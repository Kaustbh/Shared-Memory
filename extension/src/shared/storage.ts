import { browser } from "./browser";
import type { ApiSettings, TokenPair, User, Thread, StoredQueueItem } from "./types";

const KEYS = {
  settings: "settings",
  auth: "auth",
  threads: "threads",
  activeThreadId: "activeThreadId",
  queue: "queue",
} as const;

export interface StoredAuth {
  accessToken: string;
  refreshToken: string;
  user: User;
}

/** Production URL — configured via environment variables.
 * We fall back to this so users never have to configure the backend URL manually.
 * If a stored value exists (dev override), it takes priority. */
const PRODUCTION_API_URL = import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000";

export async function getSettings(): Promise<ApiSettings> {
  const result = await browser.storage.local.get(KEYS.settings);
  const stored = result[KEYS.settings] as ApiSettings | undefined;
  const apiBaseUrl = stored?.apiBaseUrl?.trim() || PRODUCTION_API_URL;
  return { apiBaseUrl };
}

export async function setSettings(settings: ApiSettings): Promise<void> {
  await browser.storage.local.set({ [KEYS.settings]: settings });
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

export async function getQueue(): Promise<StoredQueueItem[]> {
  const result = await browser.storage.local.get(KEYS.queue);
  return (result[KEYS.queue] as StoredQueueItem[] | undefined) ?? [];
}

export async function setQueue(queue: StoredQueueItem[]): Promise<void> {
  await browser.storage.local.set({ [KEYS.queue]: queue });
}

