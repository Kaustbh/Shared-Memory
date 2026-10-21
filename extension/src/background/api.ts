import { type Session } from "@supabase/supabase-js";
import { browser } from "../shared/browser";
import type { BackgroundState, Memory, MemoryPage, Thread, ThreadContext, ThreadSummary, User } from "../shared/types";
import { clearUserData, getActiveThreadId, getAppStateSnapshot, getCaptureEnabled, getQueue, getSettings, getThreadContextCache, setActiveThreadId, setCaptureEnabled, setQueue, setSettings, setThreadContextCache, setThreads, getThreads, removeThreadContextCache } from "../shared/storage";
import {
  completeSupabaseAuthCode,
  completeSupabaseAuthRedirect,
  getCurrentSession,
  getSupabaseAuthRedirectUrl,
  getSupabaseClient,
  getSupabaseEmailRedirectUrl,
  refreshCurrentSession,
  verifySessionToken,
  mapSupabaseUser,
} from "../shared/supabase";

const AUTH_DEBUG_LOGS = false;
const inFlightReads = new Map<string, Promise<unknown>>();

function coalesceRead<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const existing = inFlightReads.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const request = operation().finally(() => {
    inFlightReads.delete(key);
  });
  inFlightReads.set(key, request);
  return request;
}

function authLog(step: string, details?: Record<string, unknown>): void {
  if (!AUTH_DEBUG_LOGS) {
    return;
  }
  if (details) {
    console.info(`[auth] ${step}`, details);
    return;
  }
  console.info(`[auth] ${step}`);
}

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

function authErrorMessage(error: unknown, fallback = "Authentication failed"): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  if (typeof error === "object" && error && "message" in error) {
    const message = String((error as { message?: unknown }).message ?? "").trim();
    if (message) {
      return message;
    }
  }
  return fallback;
}

async function resolveSessionState(): Promise<{ session: Session | null; user: User | null }> {
  const session = await getCurrentSession();
  if (!session) {
    await clearUserData();
    return { session: null, user: null };
  }

  return {
    session,
    user: {
      id: session.user.id,
      email: session.user.email ?? null,
      plan: "free",
      created_at: session.user.created_at ?? "",
      updated_at: session.user.updated_at ?? "",
    },
  };
}

async function verifyNewSession(session: Session | null): Promise<{ session: Session | null; user: User | null }> {
  if (!session) {
    return { session: null, user: null };
  }

  const user = await verifySessionToken(session);
  return { session, user };
}

export async function saveApiSettings(apiBaseUrl: string): Promise<BackgroundState> {
  const normalized = normalizeApiBaseUrl(apiBaseUrl);
  await setSettings({ apiBaseUrl: normalized });
  return buildState();
}

export async function signUp(email: string, password: string): Promise<{ session: Session | null; user: User | null }> {
  await clearUserData();
  const supabase = getSupabaseClient();
  authLog("signUp:start", { email: email.trim().toLowerCase() });
  const response = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      emailRedirectTo: getSupabaseEmailRedirectUrl(),
    },
  });

  if (response.error) {
    authLog("signUp:error", { message: response.error.message });
    throw new Error(response.error.message);
  }

  // const userIdentities = response.data.user?.identities;
  // if (userIdentities && userIdentities.length === 0) {
  //   authLog("signUp:duplicate-email-detected");
  //   throw new Error("This email is already registered via another provider (like Google). Please log in instead.");
  // }

  const session = response.data.session ?? null;
  if (!session) {
    authLog("signUp:pending-verification");
    return { session: null, user: null };
  }

  const verified = await verifyNewSession(session);
  authLog("signUp:verified", { userId: verified.user?.id });
  return {
    session: verified.session,
    user: verified.user,
  };
}

export async function signInWithPassword(email: string, password: string): Promise<{ session: Session | null; user: User | null }> {
  await clearUserData();
  const supabase = getSupabaseClient();
  authLog("password-login:start", { email: email.trim().toLowerCase() });
  const response = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  if (response.error) {
    authLog("password-login:error", { message: response.error.message });
    throw new Error(response.error.message);
  }

  // const session = response.data.session ?? null;
  // if (!session) {
  //   authLog("password-login:no-session");
  //   return { session: null, user: null };
  // }

  // const verified = await verifyNewSession(session);
  // authLog("password-login:verified", { userId: verified.user?.id });
  // return {
  //   session: verified.session,
  //   user: verified.user,
  // };

  const session = response.data.session;
  const rawUser = response.data.user;

  // With email verification active, if a user tries to log in without confirming their email, 
  // Supabase throws a 400 error above instead of reaching here. 
  // Therefore, if we get here, the session and user are guaranteed to exist.
  if (!session || !rawUser) {
    authLog("password-login:unexpected-empty-payload");
    throw new Error("Login failed to establish a valid secure session.");
  }

  // ⚡ OPTIMIZATION: Instead of making a redundant network request via verifyNewSession,
  // map the user structure immediately from the authenticated response payload.
  const user = mapSupabaseUser(rawUser);

  authLog("password-login:success", { userId: user.id });
  
  return {
    session,
    user,
  };
}

export async function completeEmailVerification(code: string): Promise<{ session: Session | null; user: User | null }> {
  const completed = await completeSupabaseAuthCode(code);
  if (!completed) {
    return { session: null, user: null };
  }

  return {
    session: completed.session,
    user: completed.user,
  };
}

export async function signInWithGoogle(): Promise<{ session: Session | null; user: User | null }> {
  await clearUserData();
  const supabase = getSupabaseClient();
  const redirectTo = getSupabaseAuthRedirectUrl();
  authLog("google:start", { redirectTo });
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo,
      skipBrowserRedirect: true,
      queryParams: {
        prompt: "select_account",
      },
    },
  });

  if (error) {
    authLog("google:oauth-url-error", { message: error.message });
    throw new Error(error.message);
  }
  if (!data.url) {
    throw new Error("Unable to start Google sign-in");
  }

  authLog("google:oauth-url", { url: data.url });
  let callbackUrl: string;
  try {
    callbackUrl = await browser.identity.launchWebAuthFlow({
      url: data.url,
      interactive: true,
    });
  } catch (error) {
    authLog("google:launch-cancelled", { message: error instanceof Error ? error.message : String(error) });
    throw new Error(authErrorMessage(error, "Google sign-in was cancelled"));
  }

  if (!callbackUrl) {
    throw new Error("Google sign-in was cancelled");
  }

  authLog("google:callback", { callbackUrl });
  const completed = await completeSupabaseAuthRedirect(callbackUrl);
  if (!completed) {
    throw new Error("Google sign-in did not return an authorization code or session tokens");
  }

  authLog("google:completed", {
    userId: completed.user.id,
    email: completed.user.email,
    hasRefreshToken: Boolean(completed.session.refresh_token),
    expiresAt: completed.session.expires_at,
  });
  return {
    session: completed.session,
    user: completed.user,
  };
}

export async function logout(): Promise<void> {
  let signOutError: unknown = null;
  try {
    const { error } = await getSupabaseClient().auth.signOut({ scope: "local" });
    signOutError = error;
  } catch (error) {
    signOutError = error;
  } finally {
    // Remove all locally persisted user data even if remote session revocation fails.
    await clearUserData();
  }

  if (signOutError) {
    throw new Error("Signed out locally, but the server could not revoke the session. Reconnect and sign out again.");
  }
}

async function authorizedFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const settings = await getSettings();

  if (!settings.apiBaseUrl) {
    throw new Error("API base URL is not configured");
  }

  const session = await getCurrentSession();
  const accessToken = session?.access_token ?? null;
  if (!accessToken) {
    authLog("request:missing-session", { path });
    throw new Error("Authentication expired");
  }

  const url = new URL(path, settings.apiBaseUrl).toString();
  const requestWithToken = (token: string) => {
    const headers = new Headers(init.headers ?? {});
    headers.set("Content-Type", "application/json");
    headers.set("Authorization", `Bearer ${token}`);
    return fetch(url, { ...init, headers });
  };

  authLog("request:start", { path, url });
  let response = await requestWithToken(accessToken);

  // if (response.status === 401) {
  //   authLog("request:401-refresh", { path });
  //   const refreshedSession = await refreshCurrentSession().catch(() => null);
  //   if (refreshedSession?.access_token) {
  //     response = await requestWithToken(refreshedSession.access_token);
  //   }
  // }
  authLog("response ",{response});
  if (response.status === 401) {
    authLog("request:401", { path });
    throw new Error("The Server rejected this session. Please sign in again.");
  }

  if (!response.ok) {
    authLog("request:error", { path, status: response.status });
    throw new Error(await response.text());
  }

  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}


export async function listThreads(): Promise<Thread[]> {
  return coalesceRead("threads:list", async () => {
    const threads = await authorizedFetch<Thread[]>("/api/v1/threads");
    await setThreads(threads);
    return threads;
  });
}

export async function createThread(title: string, description: string | undefined, color: string): Promise<Thread> {
  const thread = await authorizedFetch<Thread>("/api/v1/threads", {
    method: "POST",
    body: JSON.stringify({ title, description, color }),
  });
  const previousThreadId = await getActiveThreadId();
  await Promise.all([
    setThreads([thread, ...(await getThreads()).filter((entry) => entry.id !== thread.id)]),
    setActiveThreadId(thread.id),
    removeThreadContextCache(previousThreadId),
  ]);
  return thread;
}

export async function selectThread(threadId: string): Promise<BackgroundState> {
  const previousThreadId = await getActiveThreadId();
  if (previousThreadId !== threadId) {
    await removeThreadContextCache(previousThreadId);
  }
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
  return coalesceRead(`thread:${threadId}:summary`, () =>
    authorizedFetch<ThreadSummary>(`/api/v1/memories/threads/${threadId}/summary`)
  );
}

export async function getThreadMemories(threadId: string, cursor: string | null = null, limit = 10): Promise<MemoryPage> {
  const pageSize = Number.isInteger(limit) ? Math.min(Math.max(limit, 1), 50) : 10;
  const params = new URLSearchParams({ limit: String(pageSize) });
  if (cursor) {
    params.set("cursor", cursor);
  }
  const query = params.toString();
  return coalesceRead(`thread:${threadId}:memories:${query}`, () =>
    authorizedFetch<MemoryPage>(`/api/v1/memories/threads/${threadId}?${query}`)
  );
}

export async function getThreadContext(threadId: string): Promise<ThreadContext> {
  return coalesceRead(`thread:${threadId}:context`, async () => {
    const cached = await getThreadContextCache(threadId);
    if (cached) {
      return cached;
    }
    const context = await authorizedFetch<ThreadContext>(`/api/v1/memories/threads/${threadId}/context`);
    await setThreadContextCache(threadId, context);
    return context;
  });
}

export async function createManualMemory(threadId: string, title: string, content: string): Promise<Memory> {
  await removeThreadContextCache(threadId);
  return authorizedFetch<Memory>(`/api/v1/memories/threads/${threadId}`, {
    method: "POST",
    body: JSON.stringify({ title, content }),
  });
}

export async function enqueueEvent(kind: "turn" | "selection", payload: unknown): Promise<number> {
  const threadId = typeof payload === "object" && payload && "thread_id" in payload && typeof payload.thread_id === "string"
    ? payload.thread_id
    : null;
  await removeThreadContextCache(threadId);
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

export async function getCaptureState(): Promise<boolean> {
  return getCaptureEnabled();
}

export async function toggleCaptureState(): Promise<boolean> {
  const enabled = !(await getCaptureEnabled());
  await setCaptureEnabled(enabled);
  return enabled;
}

export async function setCaptureState(enabled: boolean): Promise<boolean> {
  await setCaptureEnabled(enabled);
  return enabled;
}

export async function flushQueue(): Promise<{ processed: number; failed: number }> {
  const queue = await getQueue();
  const remaining: any[] = [];
  let processed = 0;
  let failed = 0;

  for (const item of queue) {
    try {
      const threadId = typeof item.payload === "object" && item.payload && "thread_id" in item.payload && typeof item.payload.thread_id === "string"
        ? item.payload.thread_id
        : null;
      await removeThreadContextCache(threadId);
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
  const { settings, threads, activeThreadId, queue } = await getAppStateSnapshot();

  const { session, user } = await resolveSessionState().catch(() => ({ session: null, user: null }));

  authLog("state:build", {
    authenticated: Boolean(session),
    userId: user?.id ?? null,
  });

  return {
    apiBaseUrl: settings.apiBaseUrl,
    authenticated: Boolean(session),
    user,
    threads,
    activeThreadId,
    queue,
  };
}
