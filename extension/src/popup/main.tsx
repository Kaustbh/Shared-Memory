import React, { useEffect, useMemo, useState } from "react";
import ReactDOM from "react-dom/client";
import * as Sentry from "@sentry/browser";
import { browser } from "../shared/browser";
import { sha256Hex } from "../shared/hash";
import "../styles/app.css";
import { useAppStore } from "../store/useAppStore";
import type { MemoryPage, Thread, ThreadContext } from "../shared/types";
import { completeSupabaseAuthRedirect } from "../shared/supabase";
import { AuthPage } from "./pages/AuthPage";
import { WelcomePage } from "./pages/WelcomePage";
import { DashboardPage } from "./pages/DashboardPage";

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
    queue,
    memories,
    summary,
    loading,
    error,
    refreshState,
  } = useAppStore();
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const [isCapturingEnabled, setIsCapturingEnabled] = useState(false);
  const [totalMemoryCount, setTotalMemoryCount] = useState(0);
  const [nextMemoryCursor, setNextMemoryCursor] = useState<string | null>(null);
  const [isFetchingMoreMemories, setIsFetchingMoreMemories] = useState(false);
  const [memoryContextReloadKey, setMemoryContextReloadKey] = useState(0);
  const [memorySentinel, setMemorySentinel] = useState<HTMLDivElement | null>(null);
  const [authCallbackHandled, setAuthCallbackHandled] = useState(false);
  const [threadLoadState, setThreadLoadState] = useState<"idle" | "loading" | "loaded" | "error">("idle");
  const [threadLoadError, setThreadLoadError] = useState<string | null>(null);
  const [threadReloadKey, setThreadReloadKey] = useState(0);
  const activeThread = useMemo(() => threads.find((thread) => thread.id === activeThreadId) ?? null, [threads, activeThreadId]);

  useEffect(() => {
    const currentUrl = window.location.href;
    const url = new URL(currentUrl);
    const hasOAuthCallback =
      Boolean(url.searchParams.get("code")) ||
      Boolean(url.searchParams.get("error")) ||
      Boolean(url.searchParams.get("error_description")) ||
      url.hash.includes("access_token=") ||
      url.hash.includes("refresh_token=");

    if (!hasOAuthCallback || authCallbackHandled) {
      return;
    }

    setAuthCallbackHandled(true);
    useAppStore.setState({ loading: true, error: null });

    void (async () => {
      try {
        const completed = await completeSupabaseAuthRedirect(currentUrl);
        if (completed) {
          window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to complete sign-in";
        useAppStore.setState({ error: message });
      } finally {
        await refreshState();
      }
    })();
  }, [authCallbackHandled, refreshState]);

  useEffect(() => {
    browser.tabs.query({ active: true, currentWindow: true }).then((tabs) => {
      const tab = tabs[0];
      if (tab?.id) {
        browser.tabs.sendMessage(tab.id, { type: "capture/status" })
          .then((res) => { if (res?.ok) setIsCapturingEnabled(res.enabled); })
          .catch(() => undefined);
      }
    });
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const hasOAuthCallback =
      Boolean(url.searchParams.get("code")) ||
      Boolean(url.searchParams.get("error")) ||
      Boolean(url.searchParams.get("error_description")) ||
      url.hash.includes("access_token=") ||
      url.hash.includes("refresh_token=");
    if (hasOAuthCallback) {
      return;
    }
    void refreshState();
  }, [refreshState]);

  useEffect(() => {
    if (!authenticated || !apiBaseUrl) {
      setThreadLoadState("idle");
      return;
    }

    let cancelled = false;
    setThreadLoadState("loading");
    setThreadLoadError(null);
    void browser.runtime.sendMessage({ type: "threads/list" }).then((response) => {
      if (cancelled) {
        return;
      }
      if (!response?.ok || !Array.isArray(response.threads)) {
        throw new Error(response?.error ?? "Unable to load threads");
      }
      useAppStore.setState({ threads: response.threads as Thread[] });
      setThreadLoadState("loaded");
    }).catch((requestError) => {
      if (cancelled) {
        return;
      }
      setThreadLoadError(requestError instanceof Error ? requestError.message : "Unable to load threads");
      setThreadLoadState("error");
    });

    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, authenticated, threadReloadKey]);

  useEffect(() => {
    if (!activeThreadId) {
      useAppStore.setState({ summary: null, memories: [] });
      setTotalMemoryCount(0);
      setNextMemoryCursor(null);
      return;
    }

    let cancelled = false;
    useAppStore.setState({ summary: null, memories: [] });
    setTotalMemoryCount(0);
    setNextMemoryCursor(null);

    void browser.runtime.sendMessage({ type: "thread/context", threadId: activeThreadId }).then((response) => {
      if (cancelled) {
        return;
      }
      if (!response?.ok || !response.result) {
        throw new Error(response?.error ?? "Unable to load thread context");
      }
      const context = response.result as ThreadContext;
      if (!Array.isArray(context.memories) || !Number.isInteger(context.total_count)) {
        throw new Error("Invalid thread context response");
      }
      useAppStore.setState({ summary: context.summary, memories: context.memories });
      setTotalMemoryCount(context.total_count);
      setNextMemoryCursor(context.next_cursor);
    }).catch((requestError) => {
      if (!cancelled) {
        useAppStore.setState({ summary: null, memories: [] });
        setTotalMemoryCount(0);
        setNextMemoryCursor(null);
        setLocalError(requestError instanceof Error ? requestError.message : "Unable to load thread context");
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeThreadId, memoryContextReloadKey]);

  useEffect(() => {
    if (!memorySentinel || !activeThreadId || !nextMemoryCursor) {
      return;
    }

    let disposed = false;
    let fetching = false;
    const observer = new IntersectionObserver((entries) => {
      if (disposed || fetching || !entries.some((entry) => entry.isIntersecting)) {
        return;
      }

      fetching = true;
      setIsFetchingMoreMemories(true);
      const cursor = nextMemoryCursor;
      void browser.runtime.sendMessage({ type: "thread/memories", threadId: activeThreadId, cursor, limit: 10 })
        .then((response) => {
          if (disposed) {
            return;
          }
          if (!response?.ok || !response.result) {
            throw new Error(response?.error ?? "Unable to load more memories");
          }
          const page = response.result as MemoryPage;
          if (!Array.isArray(page.items)) {
            throw new Error("Invalid memory page response");
          }
          useAppStore.setState((state) => {
            if (state.activeThreadId !== activeThreadId) {
              return state;
            }
            const existing = new Set(state.memories.map((memory) => memory.id));
            return { memories: [...state.memories, ...page.items.filter((memory) => !existing.has(memory.id))] };
          });
          setNextMemoryCursor(page.next_cursor);
        })
        .catch((requestError) => {
          if (!disposed) {
            setLocalError(requestError instanceof Error ? requestError.message : "Unable to load more memories");
          }
        })
        .finally(() => {
          fetching = false;
          if (!disposed) {
            setIsFetchingMoreMemories(false);
          }
        });
    }, { rootMargin: "160px 0px" });

    observer.observe(memorySentinel);
    return () => {
      disposed = true;
      observer.disconnect();
    };
  }, [activeThreadId, memorySentinel, nextMemoryCursor]);


  async function handleCreateThread(title: string, description: string, color: string) {
    useAppStore.setState({ loading: true, error: null });
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      if (tabs[0]?.id) {
        browser.tabs.sendMessage(tabs[0].id, { type: "capture/disable" }).catch(() => undefined);
      }
      setIsCapturingEnabled(false);

      const response = await browser.runtime.sendMessage({
        type: "threads/create",
        title,
        description: description || undefined,
        color,
      });
      if (response?.ok && response.result) {
        const created = response.result as Thread;
        useAppStore.setState({
          threads: [created, ...threads.filter((thread) => thread.id !== created.id)],
          activeThreadId: created.id,
        });
      } else {
        throw new Error(response?.error ?? "Unable to create thread");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to create thread";
      setLocalError(msg);
      throw new Error(msg);
    } finally {
      useAppStore.setState({ loading: false });
    }
  }

  async function handleCreateMemory(title: string, content: string) {
    if (!activeThreadId) {
      throw new Error("Select a thread first");
    }
    setLocalError(null);
    setLocalSuccess(null);
    useAppStore.setState({ loading: true, error: null });
    try {
      const response = await browser.runtime.sendMessage({
        type: "memory/create",
        threadId: activeThreadId,
        title,
        content,
      });
      if (!response?.ok || !response.result) {
        throw new Error(response?.error ?? "Unable to save memory");
      }
      setMemoryContextReloadKey((value) => value + 1);
      setLocalSuccess("Memory saved successfully.");
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : "Unable to save memory");
    } finally {
      useAppStore.setState({ loading: false });
    }
  }

  async function handleSelectThread(threadId: string) {
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      if (tabs[0]?.id) {
        browser.tabs.sendMessage(tabs[0].id, { type: "capture/disable" }).catch(() => undefined);
      }
      setIsCapturingEnabled(false);

      const response = await browser.runtime.sendMessage({ type: "threads/select", threadId });
      if (!response?.ok || !response.state) {
        throw new Error(response?.error ?? "Unable to select thread");
      }
      useAppStore.setState(response.state);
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

  async function toggleCapture() {
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      if (!tab?.id) throw new Error("No active tab");
      const res = await browser.tabs.sendMessage(tab.id, { type: "capture/toggle" });
      if (res?.ok) {
        setIsCapturingEnabled(res.enabled);
      }
    } catch (error) {
      setLocalError("Not on a supported LLM page.");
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
      let selectionResponse;
      try {
        selectionResponse = await browser.tabs.sendMessage(tab.id, { type: "selection/current" });
      } catch (connErr: any) {
        const msg = connErr?.message ?? "";
        if (msg.includes("invalidated") || msg.includes("Receiving end") || msg.includes("establish connection")) {
          throw new Error("Page needs a refresh — please reload the ChatGPT/Claude tab and try again.");
        }
        throw connErr;
      }
      const selectedText = selectionResponse?.text?.trim() ?? "";
      if (!selectedText) {
        throw new Error("No selected text found. Select some text on the page first.");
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

  /** Send text to the active tab's LLM composer via the content script. */
  async function handleInsert(text: string) {
    setLocalError(null);
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      if (!tab?.id) throw new Error("No active tab found");
      let response;
      try {
        response = await browser.tabs.sendMessage(tab.id, { type: "insertion/insert", text });
      } catch (connErr: any) {
        const msg = connErr?.message ?? "";
        if (msg.includes("invalidated") || msg.includes("Receiving end") || msg.includes("establish connection")) {
          throw new Error("Page needs a refresh — please reload the ChatGPT/Claude tab and try again.");
        }
        throw connErr;
      }
      if (!response?.ok) throw new Error(response?.error ?? "Insert failed");
      setLocalSuccess("Context inserted into chat!");
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Insert failed");
    }
  }

  if (!authenticated) {
    return <AuthPage />;
  }

  if (threads.length === 0) {
    if (threadLoadState === "idle" || threadLoadState === "loading") {
      return (
        <main className="flex min-h-[500px] w-full items-center justify-center bg-background text-on-background">
          <p className="text-sm text-on-surface-variant">Loading your threads…</p>
        </main>
      );
    }

    if (threadLoadState === "error") {
      return (
        <main className="flex min-h-[500px] w-full flex-col items-center justify-center gap-3 bg-background px-6 text-center text-on-background">
          <p className="text-sm text-error">{threadLoadError ?? "Unable to load your threads."}</p>
          <button
            type="button"
            onClick={() => setThreadReloadKey((value) => value + 1)}
            className="rounded-lg border border-outline-variant px-4 py-2 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container"
          >
            Retry
          </button>
        </main>
      );
    }

    return (
      <WelcomePage
        loading={loading}
        error={error}
          onCreateThread={async (title, description, color) => {
          setLocalError(null);
          try {
            await handleCreateThread(title, description, color);
          } catch (e) {
            throw e;
          }
          }}
          onLogout={() => browser.runtime.sendMessage({ type: "auth/logout" }).then(() => refreshState()).catch(() => undefined)}
      />
    );
  }

  return (
    <DashboardPage
      user={user}
      threads={threads}
      activeThread={activeThread}
      activeThreadId={activeThreadId}
      memories={memories}
      summary={summary}
      queue={queue}
      isCapturingEnabled={isCapturingEnabled}
      loading={loading}
      error={error}
      localError={localError}
      localSuccess={localSuccess}
      totalMemoryCount={totalMemoryCount}
      hasMoreMemories={Boolean(nextMemoryCursor)}
      isLoadingMoreMemories={isFetchingMoreMemories}
      memorySentinelRef={setMemorySentinel}
      onSelectThread={(id) => void handleSelectThread(id)}
      onCreateThread={async (title, description, color) => {
        setLocalError(null);
        await handleCreateThread(title, description, color);
      }}
      onCreateMemory={handleCreateMemory}
      onToggleCapture={() => void toggleCapture()}
      onRefresh={() => void refreshState()}
      onFlushQueue={() => void handleFlushQueue()}
      onCaptureSelection={() => void handleCaptureSelection()}
      onLogout={() => browser.runtime.sendMessage({ type: "auth/logout" }).then(() => refreshState()).catch(() => undefined)}
      onInsert={(text) => void handleInsert(text)}
    />
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
