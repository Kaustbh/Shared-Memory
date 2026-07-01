import React, { useEffect, useMemo, useState } from "react";
import ReactDOM from "react-dom/client";
import * as Sentry from "@sentry/browser";
import { browser } from "../shared/browser";
import { sha256Hex } from "../shared/hash";
import "../styles/app.css";
import { useAppStore } from "../store/useAppStore";
import type { Memory, Thread, ThreadSummary } from "../shared/types";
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
    queueLength,
    memories,
    summary,
    searchQuery,
    loading,
    error,
    setSearchQuery,
    refreshState,
  } = useAppStore();
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const [selectedMemoryIds, setSelectedMemoryIds] = useState<Set<string>>(new Set());
  const [isCapturingEnabled, setIsCapturingEnabled] = useState(false);
  const activeThread = useMemo(() => threads.find((thread) => thread.id === activeThreadId) ?? null, [threads, activeThreadId]);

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
        const loaded = response.result as Memory[];
        useAppStore.setState({ memories: loaded });
        // Default: all memories selected
        setSelectedMemoryIds(new Set(loaded.map((m) => m.id)));
      }
    }).catch(() => undefined);
  }, [activeThreadId]);


  async function handleCreateThread(title: string, description: string) {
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
        const found = result.items?.map((item) => item.memory) ?? [];
        useAppStore.setState({ memories: found });
        setSelectedMemoryIds(new Set(found.map((m) => m.id)));
      } else {
        throw new Error(response?.error ?? "Search failed");
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Search failed");
    }
  }

  /** Send text to the active tab's LLM composer via the content script. */
  async function handleInsert(text: string) {
    setLocalError(null);
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      if (!tab?.id) throw new Error("No active tab found");
      const response = await browser.tabs.sendMessage(tab.id, { type: "insertion/insert", text });
      if (!response?.ok) throw new Error(response?.error ?? "Insert failed");
      setLocalSuccess("Context inserted into chat!");
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Insert failed");
    }
  }

  function buildContextBlock(selectedIds: Set<string>, includeSummary: boolean): string {
    const parts: string[] = ["[Memory Context — Shared Memory Extension]"];
    if (includeSummary && summary) {
      parts.push(`Summary:\n${summary.summary_text}`);
    }
    const selected = memories.filter((m) => selectedIds.has(m.id));
    if (selected.length > 0) {
      parts.push("Key facts:");
      selected.forEach((m) => parts.push(`• ${m.title}: ${m.canonical_text}`));
    }
    parts.push("---\nWith this context in mind, please help me with:");
    return parts.join("\n\n");
  }

  const allSelected = memories.length > 0 && selectedMemoryIds.size === memories.length;

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedMemoryIds(new Set());
    } else {
      setSelectedMemoryIds(new Set(memories.map((m) => m.id)));
    }
  }

  function toggleMemory(id: string) {
    setSelectedMemoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (!authenticated) {
    return <AuthPage />;
  }

  if (threads.length === 0) {
    return (
      <WelcomePage
        loading={loading}
        error={error}
        onCreateThread={async (title, description) => {
          setLocalError(null);
          try {
            await handleCreateThread(title, description);
          } catch (e) {
            throw e;
          }
        }}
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
      queueLength={queueLength}
      isCapturingEnabled={isCapturingEnabled}
      loading={loading}
      error={error}
      localError={localError}
      localSuccess={localSuccess}
      selectedMemoryIds={selectedMemoryIds}
      searchQuery={searchQuery}
      onSelectThread={(id) => void handleSelectThread(id)}
      onCreateThread={async (title, description) => {
        setLocalError(null);
        await handleCreateThread(title, description);
      }}
      onToggleCapture={() => void toggleCapture()}
      onRefresh={() => void refreshState()}
      onFlushQueue={() => void handleFlushQueue()}
      onCaptureSelection={() => void handleCaptureSelection()}
      onLogout={() => browser.runtime.sendMessage({ type: "auth/logout" }).then(() => refreshState()).catch(() => undefined)}
      onInsert={(text) => void handleInsert(text)}
      onInsertMemories={() => void handleInsert(buildContextBlock(selectedMemoryIds, Boolean(summary)))}
      onSearch={(query) => { setSearchQuery(query); if (query.trim()) void handleSearch(); else void refreshState(); }}
      onToggleMemory={(id) => toggleMemory(id)}
      onToggleSelectAll={() => toggleSelectAll()}
    />
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
