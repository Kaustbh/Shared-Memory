import { browser } from "../shared/browser";
import type { TokenPair, Thread, ThreadSummary, Memory, BackgroundState } from "../shared/types";
import { getAuth, getSettings, setAuth, setSettings, setThreads, getThreads, getQueue, setQueue, StoredQueueItem, getActiveThreadId, setActiveThreadId } from "../shared/storage";

function normalizeApiBaseUrl(rawApiBaseUrl: string): string {
  const value = rawApiBaseUrl.trim();
  if (!value) {
    throw new Error("API base URL is not configured");
  }
  if (/^https?:\/\//i.test(value)) {
    return new URL(value).origin;
  }
  const inferred = value.startsWith("localhost") || value.startsWith("127.0.0.1") ? `http://${value}` : `https://${value}`;
  return new URL(inferred).origin;
}

export async function saveApiSettings(apiBaseUrl: string): Promise<BackgroundState> {
  const normalized = normalizeApiBaseUrl(apiBaseUrl);
  await setSettings({ apiBaseUrl: normalized });
  return buildState();
}

export async function register(email: string, password: string): Promise<TokenPair> {
  const { apiBaseUrl } = await getSettings();
  const response = await fetch(new URL("/api/v1/auth/register", apiBaseUrl).toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) {
    throw new Error(await response.text());
  }
  const tokenPair = (await response.json()) as TokenPair;
  await setAuth({
    accessToken: tokenPair.access_token,
    refreshToken: tokenPair.refresh_token,
    user: tokenPair.user,
  });
  await setThreads([]);
  await setActiveThreadId(null);
  await setQueue([]);
  return tokenPair;
}

export async function login(email: string, password: string): Promise<TokenPair> {
  const { apiBaseUrl } = await getSettings();
  const response = await fetch(new URL("/api/v1/auth/login", apiBaseUrl).toString(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!response.ok) {
    throw new Error(await response.text());
  }
  const tokenPair = (await response.json()) as TokenPair;
  await setAuth({
    accessToken: tokenPair.access_token,
    refreshToken: tokenPair.refresh_token,
    user: tokenPair.user,
  });
  await setThreads([]);
  await setActiveThreadId(null);
  await setQueue([]);
  return tokenPair;
}

export async function logout(): Promise<void> {
  const settings = await getSettings();
  const auth = await getAuth();
  if (auth && settings.apiBaseUrl) {
    await fetch(new URL("/api/v1/auth/logout", settings.apiBaseUrl).toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: auth.refreshToken }),
    }).catch(() => undefined);
  }
  await setAuth(null);
  await setThreads([]);
  await setActiveThreadId(null);
  await setQueue([]);
}

// ---------------------------------------------------------------------------
// Refresh mutex — ensures only one /auth/refresh call is in-flight at a time.
// All parallel callers that hit a 401 simultaneously share the same Promise,
// so we only send ONE refresh request to the backend instead of N.
// ---------------------------------------------------------------------------
let _refreshPromise: Promise<void> | null = null;

async function refreshIfNeeded(): Promise<void> {
  if (_refreshPromise) {
    // Another caller is already refreshing — wait for it to finish.
    return _refreshPromise;
  }

  _refreshPromise = (async () => {
    const settings = await getSettings();
    const auth = await getAuth();
    if (!auth || !settings.apiBaseUrl) {
      return;
    }
    const response = await fetch(new URL("/api/v1/auth/refresh", settings.apiBaseUrl).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: auth.refreshToken }),
    });
    if (!response.ok) {
      throw new Error(await response.text());
    }
    const tokenPair = (await response.json()) as TokenPair;
    await setAuth({
      accessToken: tokenPair.access_token,
      refreshToken: tokenPair.refresh_token,
      user: tokenPair.user,
    });
  })().finally(() => {
    // Release the mutex regardless of success or failure.
    _refreshPromise = null;
  });

  return _refreshPromise;
}

async function authorizedFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const settings = await getSettings();
  const auth = await getAuth();
  if (!settings.apiBaseUrl) {
    throw new Error("API base URL is not configured");
  }
  const headers = new Headers(init.headers ?? {});
  headers.set("Content-Type", "application/json");
  if (auth?.accessToken) {
    headers.set("Authorization", `Bearer ${auth.accessToken}`);
  }
  const url = new URL(path, settings.apiBaseUrl).toString();
  let response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    if (auth?.refreshToken) {
      try {
        await refreshIfNeeded(); // serialized via mutex
      } catch {
        await setAuth(null);
        throw new Error("Authentication expired");
      }
      const refreshed = await getAuth();
      if (!refreshed?.accessToken) {
        await setAuth(null);
        throw new Error("Authentication expired");
      }
      headers.set("Authorization", `Bearer ${refreshed.accessToken}`);
      response = await fetch(url, { ...init, headers });
    } else {
      await setAuth(null);
      throw new Error("Authentication expired");
    }
  }
  if (!response.ok) {
    throw new Error(await response.text());
  }
  return (await response.json()) as T;
}

export async function listThreads(): Promise<Thread[]> {
  const threads = await authorizedFetch<Thread[]>("/api/v1/threads");
  await setThreads(threads);
  return threads;
}

export async function createThread(title: string, description?: string): Promise<Thread> {
  const thread = await authorizedFetch<Thread>("/api/v1/threads", {
    method: "POST",
    body: JSON.stringify({ title, description }),
  });
  const threads = await getThreads();
  await setThreads([thread, ...threads.filter((entry) => entry.id !== thread.id)]);
  return thread;
}

export async function selectThread(threadId: string): Promise<BackgroundState> {
  await setActiveThreadId(threadId);
  return buildState();
}

export async function searchMemories(query: string, threadId?: string | null, memoryType?: string | null) {
  return authorizedFetch("/api/v1/memories/search", {
    method: "POST",
    body: JSON.stringify({ query, thread_id: threadId, memory_type: memoryType, limit: 10 }),
  });
}

export async function getThreadSummary(threadId: string): Promise<ThreadSummary> {
  return authorizedFetch<ThreadSummary>(`/api/v1/memories/threads/${threadId}/summary`);
}

export async function getThreadMemories(threadId: string): Promise<Memory[]> {
  return authorizedFetch<Memory[]>(`/api/v1/memories/threads/${threadId}`);
}

export async function enqueueEvent(kind: "turn" | "selection", payload: unknown): Promise<number> {
  const queue = await getQueue();
  queue.push({
    id: crypto.randomUUID(),
    kind,
    payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
  });
  await setQueue(queue);
  return queue.length;
}

export async function flushQueue(): Promise<{ processed: number; failed: number }> {
  const queue = await getQueue();
  const remaining: StoredQueueItem[] = [];
  let processed = 0;
  let failed = 0;

  for (const item of queue) {
    try {
      if (item.kind === "turn") {
        await authorizedFetch("/api/v1/capture/turns", { method: "POST", body: JSON.stringify(item.payload) });
      } else {
        await authorizedFetch("/api/v1/capture/selections", { method: "POST", body: JSON.stringify(item.payload) });
      }
      processed += 1;
    } catch {
      failed += 1;
      remaining.push({ ...item, attempts: item.attempts + 1 });
    }
  }

  await setQueue(remaining);
  return { processed, failed };
}

export async function buildState(): Promise<BackgroundState> {
  const [settings, auth, threads, activeThreadId, queue] = await Promise.all([
    getSettings(),
    getAuth(),
    getThreads(),
    getActiveThreadId(),
    getQueue(),
  ]);
  return {
    apiBaseUrl: settings.apiBaseUrl,
    authenticated: Boolean(auth?.accessToken),
    user: auth?.user ?? null,
    accessToken: auth?.accessToken ?? null,
    refreshToken: auth?.refreshToken ?? null,
    threads,
    activeThreadId,
    queueLength: queue.length,
  };
}
