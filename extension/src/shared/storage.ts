import { browser } from "./browser";
import type { ApiSettings, TokenPair, User, Thread, ThreadContext, StoredQueueItem } from "./types";

const KEYS = {
  settings: "settings",
  auth: "auth",
  threads: "threads",
  activeThreadId: "activeThreadId",
  queue: "queue",
  captureEnabled: "shared-memory-auto-capture-enabled",
} as const;

export interface StoredAuth {
  accessToken: string;
  refreshToken: string;
  user: User;
}

const PRODUCTION_API_URL = import.meta.env.VITE_API_BASE_URL;

export async function getSettings(): Promise<ApiSettings> {
  const result = await browser.storage.local.get(KEYS.settings);
  const stored = result[KEYS.settings] as ApiSettings | undefined;
  const apiBaseUrl = stored?.apiBaseUrl?.trim() || PRODUCTION_API_URL;
  return { apiBaseUrl };
}

export async function setSettings(settings: ApiSettings): Promise<void> {
  await browser.storage.local.set({ [KEYS.settings]: settings });
}

export async function getAppStateSnapshot(): Promise<{
  settings: ApiSettings;
  threads: Thread[];
  activeThreadId: string | null;
  queue: StoredQueueItem[];
}> {
  const result = await browser.storage.local.get([
    KEYS.settings,
    KEYS.threads,
    KEYS.activeThreadId,
    KEYS.queue,
  ]);
  const settings = result[KEYS.settings] as ApiSettings | undefined;

  return {
    settings: { apiBaseUrl: settings?.apiBaseUrl?.trim() || PRODUCTION_API_URL },
    threads: (result[KEYS.threads] as Thread[] | undefined) ?? [],
    activeThreadId: (result[KEYS.activeThreadId] as string | undefined) ?? null,
    queue: (result[KEYS.queue] as StoredQueueItem[] | undefined) ?? [],
  };
}

export async function getAuth(): Promise<StoredAuth | null> {
  const result = await browser.storage.local.get(KEYS.auth);
  return (result[KEYS.auth] as StoredAuth | undefined) ?? null;
}

export async function setAuth(auth: StoredAuth | null): Promise<void> {
  if (auth === null) {
    await browser.storage.local.remove(KEYS.auth);
    return;
  }
  await browser.storage.local.set({ [KEYS.auth]: auth });
}

export async function getThreads(): Promise<Thread[]> {
  const result = await browser.storage.local.get(KEYS.threads);
  return (result[KEYS.threads] as Thread[] | undefined) ?? [];
}

export async function setThreads(threads: Thread[]): Promise<void> {
  await browser.storage.local.set({ [KEYS.threads]: threads });
}

export async function getActiveThreadId(): Promise<string | null> {
  const result = await browser.storage.local.get(KEYS.activeThreadId);
  return (result[KEYS.activeThreadId] as string | undefined) ?? null;
}

export async function setActiveThreadId(activeThreadId: string | null): Promise<void> {
  if (activeThreadId === null) {
    await browser.storage.local.remove(KEYS.activeThreadId);
    return;
  }
  await browser.storage.local.set({ [KEYS.activeThreadId]: activeThreadId });
}

function threadContextCacheKey(threadId: string): string {
  return `thread_${threadId}`;
}

export async function getThreadContextCache(threadId: string): Promise<ThreadContext | null> {
  const key = threadContextCacheKey(threadId);
  const result = await browser.storage.local.get(key);
  const context = result[key] as ThreadContext | undefined;
  if (
    !context ||
    !Array.isArray(context.memories) ||
    !Number.isInteger(context.total_count) ||
    context.total_count < 0 ||
    (context.next_cursor !== null && typeof context.next_cursor !== "string")
  ) {
    return null;
  }
  return context;
}

export async function setThreadContextCache(threadId: string, context: ThreadContext): Promise<void> {
  // Persist the initial context page only. Infinite-scroll pages stay in popup RAM.
  await browser.storage.local.set({
    [threadContextCacheKey(threadId)]: {
      summary: context.summary,
      memories: context.memories,
      total_count: context.total_count,
      next_cursor: context.next_cursor,
    },
  });
}

export async function removeThreadContextCache(threadId: string | null): Promise<void> {
  if (threadId) {
    await browser.storage.local.remove(threadContextCacheKey(threadId));
  }
}

export async function getQueue(): Promise<StoredQueueItem[]> {
  const result = await browser.storage.local.get(KEYS.queue);
  return (result[KEYS.queue] as StoredQueueItem[] | undefined) ?? [];
}

export async function setQueue(queue: StoredQueueItem[]): Promise<void> {
  await browser.storage.local.set({ [KEYS.queue]: queue });
}

export async function getCaptureEnabled(): Promise<boolean> {
  const result = await browser.storage.local.get(KEYS.captureEnabled);
  return result[KEYS.captureEnabled] === true;
}

export async function setCaptureEnabled(enabled: boolean): Promise<void> {
  await browser.storage.local.set({ [KEYS.captureEnabled]: enabled });
}


export async function clearUserData(): Promise<void> {
  const stored = await browser.storage.local.get();
  const keysToRemove = Object.keys(stored).filter((key) =>
    key === KEYS.auth ||
    key === KEYS.threads ||
    key === KEYS.activeThreadId ||
    key === KEYS.queue ||
    key === KEYS.captureEnabled ||
    key.startsWith("thread_") ||
    key.startsWith("thread-context:") ||
    key.startsWith("sb-")
  );

  if (keysToRemove.length > 0) {
    await browser.storage.local.remove(keysToRemove);
  }
}