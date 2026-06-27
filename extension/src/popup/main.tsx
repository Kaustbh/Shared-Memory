import React, { useEffect, useMemo, useState } from "react";
import ReactDOM from "react-dom/client";
import * as Sentry from "@sentry/browser";
import { browser } from "../shared/browser";
import { sha256Hex } from "../shared/hash";
import "../styles/app.css";
import { useAppStore } from "../store/useAppStore";
import type { Memory, Thread, ThreadSummary } from "../shared/types";

const sentryDsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
if (sentryDsn) {
  Sentry.init({ dsn: sentryDsn, tracesSampleRate: 0.1 });
}

async function sendMessage<T>(message: unknown): Promise<T> {
  const response = await browser.runtime.sendMessage(message);
  if (!response?.ok) {
    throw new Error(response?.error ?? "Unknown extension error");
  }
  return response as T;
}

function App() {
  const {
    apiBaseUrl,
    authenticated,
    user,
    threads,
    activeThreadId,
    queueLength,
    memories,
    summary,
    searchQuery,
    loading,
    error,
    setSearchQuery,
    refreshState,
  } = useAppStore();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [threadTitle, setThreadTitle] = useState("");
  const [threadDescription, setThreadDescription] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const activeThread = useMemo(() => threads.find((thread) => thread.id === activeThreadId) ?? null, [threads, activeThreadId]);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  useEffect(() => {
    if (!authenticated || !apiBaseUrl) {
      return;
    }
    void browser.runtime.sendMessage({ type: "threads/list" }).then((response) => {
      if (response?.ok && response.threads) {
        useAppStore.setState({ threads: response.threads as Thread[] });
      }
    });
  }, [apiBaseUrl, authenticated]);

  useEffect(() => {
    if (!activeThreadId) {
      useAppStore.setState({ summary: null, memories: [] });
      return;
    }
    void browser.runtime.sendMessage({ type: "thread/summary", threadId: activeThreadId }).then((response) => {
      if (response?.ok && response.result) {
        useAppStore.setState({ summary: response.result as ThreadSummary });
      }
    }).catch(() => undefined);
    void browser.runtime.sendMessage({ type: "thread/memories", threadId: activeThreadId }).then((response) => {
      if (response?.ok && response.result) {
        useAppStore.setState({ memories: response.result as Memory[] });
      }
    }).catch(() => undefined);
  }, [activeThreadId]);

  async function handleAuth() {
    setLocalError(null);
    setLocalSuccess(null);
    useAppStore.setState({ loading: true });
    try {
      const message =
        mode === "login"
          ? { type: "auth/login", email, password }
          : { type: "auth/register", email, password };
      const response = await sendMessage<{ ok: true }>(message);
      if (response.ok) {
        setLocalSuccess(mode === "login" ? "Logged in." : "Account created.");
        await refreshState();
        const listResponse = await browser.runtime.sendMessage({ type: "threads/list" });
        if (listResponse?.ok && listResponse.threads) {
          useAppStore.setState({ threads: listResponse.threads as Thread[] });
        }
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Auth failed");
      useAppStore.setState({ loading: false });
    }
  }

  async function handleCreateThread() {
    setLocalError(null);
    try {
      const response = await browser.runtime.sendMessage({
        type: "threads/create",
        title: threadTitle,
        description: threadDescription || undefined,
      });
      if (response?.ok && response.result) {
        const created = response.result as Thread;
        useAppStore.setState({
          threads: [created, ...threads.filter((thread) => thread.id !== created.id)],
          activeThreadId: created.id,
        });
        setThreadTitle("");
        setThreadDescription("");
      } else {
        throw new Error(response?.error ?? "Unable to create thread");
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Unable to create thread");
    }
  }

  async function handleSelectThread(threadId: string) {
    try {
      const response = await browser.runtime.sendMessage({ type: "threads/select", threadId });
      if (response?.ok && response.state) {
        useAppStore.setState(response.state);
      }
      await refreshState();
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Unable to select thread");
    }
  }

  async function handleFlushQueue() {
    try {
      const response = await browser.runtime.sendMessage({ type: "queue/flush" });
      if (!response?.ok) {
        throw new Error(response?.error ?? "Queue flush failed");
      }
      await refreshState();
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Queue flush failed");
    }
  }

  async function handleCaptureSelection() {
    setLocalError(null);
    try {
      const activeTabs = await browser.tabs.query({ active: true, currentWindow: true });
      const tab = activeTabs[0];
      if (!tab?.id) {
        throw new Error("No active tab");
      }
      const selectionResponse = await browser.tabs.sendMessage(tab.id, { type: "selection/current" });
      const selectedText = selectionResponse?.text?.trim() ?? "";
      if (!selectedText) {
        throw new Error("No selected text found");
      }
      if (!activeThreadId) {
        throw new Error("Select a thread first");
      }
      const payload = {
        thread_id: activeThreadId,
        source_site: tab.url ? new URL(tab.url).hostname : null,
        source_url: tab.url ?? null,
        selected_text: selectedText,
        selection_hash: await sha256Hex(selectedText),
      };
      const response = await browser.runtime.sendMessage({ type: "capture/selection", payload });
      if (!response?.ok) {
        throw new Error(response?.error ?? "Unable to queue selection");
      }
      setLocalSuccess("Selection queued for processing.");
      await refreshState();
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Selection capture failed");
    }
  }

  async function handleSearch() {
    setLocalError(null);
    try {
      const response = await browser.runtime.sendMessage({
        type: "memories/search",
        query: searchQuery,
        threadId: activeThreadId,
      });
      if (response?.ok && response.result) {
        const result = response.result as { items?: Array<{ memory: Memory; score: number }> };
        useAppStore.setState({ memories: result.items?.map((item) => item.memory) ?? [] });
      } else {
        throw new Error(response?.error ?? "Search failed");
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Search failed");
    }
  }

  return (
    <div className="shell">
      <div className="panel">
        <header className="hero">
          <div className="eyebrow">Shared Memory</div>
          <h1 className="title">Cross-browser memory layer</h1>
          <p className="subtitle">
            Capture prompts, summarize threads, and reuse memories across ChatGPT and Claude.
          </p>
        </header>

        <div className="content">
          {!authenticated ? (
            <section className="card stack">
              <div className="tabs">
                <button className={`tab ${mode === "login" ? "active" : ""}`} onClick={() => setMode("login")}>
                  Login
                </button>
                <button className={`tab ${mode === "register" ? "active" : ""}`} onClick={() => setMode("register")}>
                  Register
                </button>
              </div>
              <div>
                <label className="label">Email</label>
                <input className="input" value={email} onChange={(event) => setEmail(event.target.value)} />
              </div>
              <div>
                <label className="label">Password</label>
                <input
                  className="input"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </div>
                <button className="button" onClick={() => void handleAuth()} disabled={loading}>
                  {mode === "login" ? "Login" : "Create account"}
                </button>
            </section>
          ) : (
            <>
              <section className="card stack">
                <div className="row wrap" style={{ justifyContent: "space-between" }}>
                  <div>
                    <div className="meta">{user?.email ?? "Signed in"}</div>
                    <div className="title" style={{ fontSize: 18, margin: "2px 0 0" }}>
                      {activeThread?.title ?? "No thread selected"}
                    </div>
                  </div>
                  <button className="button secondary" onClick={() => void browser.runtime.openOptionsPage()}>
                    Settings
                  </button>
                </div>
                <div className="meta">Queued events: {queueLength}</div>
                <div className="row wrap">
                  <button className="button secondary" onClick={() => void refreshState()}>
                    Refresh
                  </button>
                  <button className="button secondary" onClick={() => void handleFlushQueue()}>
                    Sync
                  </button>
                  <button
                    className="button danger"
                    onClick={() => browser.runtime.sendMessage({ type: "auth/logout" }).then(() => refreshState()).catch(() => undefined)}
                  >
                    Logout
                  </button>
                </div>
              </section>

              <section className="card stack">
                <div className="title" style={{ fontSize: 18, margin: 0 }}>
                  Threads
                </div>
                <div className="stack">
                  <input className="input" placeholder="Thread title" value={threadTitle} onChange={(e) => setThreadTitle(e.target.value)} />
                  <textarea
                    className="textarea"
                    placeholder="Description"
                    value={threadDescription}
                    onChange={(e) => setThreadDescription(e.target.value)}
                  />
                  <button className="button" onClick={() => void handleCreateThread()} disabled={!threadTitle.trim()}>
                    Create thread
                  </button>
                </div>
                <div className="list">
                  {threads.map((thread) => (
                    <button
                      key={thread.id}
                      className={`list-item ${thread.id === activeThreadId ? "active" : ""}`}
                      onClick={() => void handleSelectThread(thread.id)}
                    >
                      <div className="row wrap" style={{ justifyContent: "space-between" }}>
                        <strong>{thread.title}</strong>
                        <span className="meta">{thread.status}</span>
                      </div>
                      {thread.description ? <div className="meta">{thread.description}</div> : null}
                    </button>
                  ))}
                </div>
              </section>

              <section className="card stack">
                <div className="title" style={{ fontSize: 18, margin: 0 }}>
                  Capture
                </div>
                <div className="row wrap">
                  <button className="button secondary" onClick={() => void handleCaptureSelection()} disabled={!activeThreadId}>
                    Save selection
                  </button>
                </div>
                <div className="meta">
                  {summary ? `Summary v${summary.version}: ${summary.summary_text.slice(0, 180)}` : "No summary yet."}
                </div>
              </section>

              <section className="card stack">
                <div className="row wrap" style={{ justifyContent: "space-between" }}>
                  <div className="title" style={{ fontSize: 18, margin: 0 }}>
                    Memory Search
                  </div>
                  <button className="button secondary" onClick={() => void handleSearch()} disabled={!searchQuery.trim()}>
                    Search
                  </button>
                </div>
                <input
                  className="input"
                  placeholder="Search memories"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
                <div className="list">
                  {memories.map((memory) => (
                    <div key={memory.id} className="list-item">
                      <div className="row wrap" style={{ justifyContent: "space-between" }}>
                        <strong>{memory.title}</strong>
                        <span className="meta">{memory.memory_type}</span>
                      </div>
                      <div className="meta">{memory.canonical_text}</div>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}

          {localError || error ? <div className="error">{localError ?? error}</div> : null}
          {localSuccess ? <div className="success">{localSuccess}</div> : null}
        </div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
