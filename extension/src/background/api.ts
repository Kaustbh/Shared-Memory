import { type Session } from "@supabase/supabase-js";
import { browser } from "../shared/browser";
import type { BackgroundState, Memory, Thread, ThreadSummary, User } from "../shared/types";
import { getActiveThreadId, getAuth, getQueue, getSettings, setActiveThreadId, setAuth, setQueue, setSettings, setThreads, getThreads } from "../shared/storage";
import {
  completeSupabaseAuthCode,
  completeSupabaseAuthRedirect,
  getCurrentSession,
  getSupabaseAuthRedirectUrl,
  getSupabaseClient,
  getSupabaseEmailRedirectUrl,
  getVerifiedSession,
  mapSessionToStoredUser,
  verifySessionToken,
} from "../shared/supabase";

const AUTH_DEBUG_LOGS = false;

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

async function persistSessionState(session: Session | null, user?: User | null): Promise<void> {
  if (!session) {
    await setAuth(null);
    return;
  }

  await setAuth({
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    user: user ?? mapSessionToStoredUser(session),
  });
}

async function clearSessionState(): Promise<void> {
  const supabase = getSupabaseClient();
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  await setAuth(null);
}

async function resolveSessionState(): Promise<{ session: Session | null; user: User | null }> {
  const session = await getCurrentSession();
  if (!session) {
    await persistSessionState(null);
    return { session: null, user: null };
  }

  await persistSessionState(session);
  return { session, user: mapSessionToStoredUser(session) };
}

async function persistVerifiedSession(session: Session | null): Promise<{ session: Session | null; user: User | null }> {
  if (!session) {
    await persistSessionState(null);
    return { session: null, user: null };
  }

  const user = await verifySessionToken(session);
  await persistSessionState(session, user);
  return { session, user };
}

export async function saveApiSettings(apiBaseUrl: string): Promise<BackgroundState> {
  const normalized = normalizeApiBaseUrl(apiBaseUrl);
  await setSettings({ apiBaseUrl: normalized });
  return buildState();
}

export async function signUp(email: string, password: string): Promise<{ session: Session | null; user: User | null }> {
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

  const userIdentities = response.data.user?.identities;
  if (userIdentities && userIdentities.length === 0) {
    authLog("signUp:duplicate-email-detected");
    throw new Error("This email is already registered via another provider (like Google). Please log in instead.");
  }

  const session = response.data.session ?? null;
  if (!session) {
    authLog("signUp:pending-verification");
    await persistSessionState(null);
    return { session: null, user: null };
  }

  const verified = await persistVerifiedSession(session);
  authLog("signUp:verified", { userId: verified.user?.id });
  return {
    session: verified.session,
    user: verified.user,
  };
}

export async function signInWithPassword(email: string, password: string): Promise<{ session: Session | null; user: User | null }> {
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

  const session = response.data.session ?? null;
  if (!session) {
    authLog("password-login:no-session");
    await persistSessionState(null);
    return { session: null, user: null };
  }

  const verified = await persistVerifiedSession(session);
  authLog("password-login:verified", { userId: verified.user?.id });
  return {
    session: verified.session,
    user: verified.user,
  };
}

export async function completeEmailVerification(code: string): Promise<{ session: Session | null; user: User | null }> {
  const completed = await completeSupabaseAuthCode(code);
  if (!completed) {
    return { session: null, user: null };
  }

  await persistSessionState(completed.session, completed.user);
  return {
    session: completed.session,
    user: completed.user,
  };
}

export async function signInWithGoogle(): Promise<{ session: Session | null; user: User | null }> {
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
  await persistSessionState(completed.session, completed.user);
  return {
    session: completed.session,
    user: completed.user,
  };
}

export async function logout(): Promise<void> {
  const supabase = getSupabaseClient();
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  await setAuth(null);
  await setThreads([]);
  await setActiveThreadId(null);
  await setQueue([]);
}

async function authorizedFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const settings = await getSettings();

  if (!settings.apiBaseUrl) {
    throw new Error("API base URL is not configured");
  }

  const verified = await getVerifiedSession();
  const session = verified?.session ?? null;
  const accessToken = session?.access_token ?? null;
  if (!accessToken) {
    authLog("request:missing-session", { path });
    throw new Error("Authentication expired");
  }

  if (verified?.session) {
    await persistSessionState(verified.session, verified.user);
  }

  const headers = new Headers(init.headers ?? {});
  headers.set("Content-Type", "application/json");
  headers.set("Authorization", `Bearer ${accessToken}`);

  const url = new URL(path, settings.apiBaseUrl).toString();
  authLog("request:start", { path, url });
  const response = await fetch(url, { ...init, headers });

  if (response.status === 401) {
    authLog("request:401", { path });
    await clearSessionState();
    throw new Error("Authentication expired");
  }

  if (!response.ok) {
    authLog("request:error", { path, status: response.status });
    throw new Error(await response.text());
  }

  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}


export async function listThreads(): Promise<Thread[]> {
  const threads = await authorizedFetch<Thread[]>("/api/v1/threads");
  
  await setThreads(threads);
  return threads;
}

export async function createThread(title: string, description: string | undefined, color: string): Promise<Thread> {
  const thread = await authorizedFetch<Thread>("/api/v1/threads", {
    method: "POST",
    body: JSON.stringify({ title, description, color }),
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

export async function createManualMemory(threadId: string, title: string, content: string): Promise<Memory> {
  return authorizedFetch<Memory>(`/api/v1/memories/threads/${threadId}`, {
    method: "POST",
    body: JSON.stringify({ title, content }),
  });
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
  const remaining: any[] = [];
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

  const { session, user } = await resolveSessionState().catch(() => ({ session: null, user: null }));
  const currentUser = session ? user ?? auth?.user ?? null : auth?.user ?? null;
  const accessToken = session?.access_token ?? auth?.accessToken ?? null;
  const refreshToken = session?.refresh_token ?? auth?.refreshToken ?? null;

  authLog("state:build", {
    authenticated: Boolean(accessToken),
    userId: currentUser?.id ?? null,
    hasRefreshToken: Boolean(refreshToken),
  });

  return {
    apiBaseUrl: settings.apiBaseUrl,
    authenticated: Boolean(accessToken),
    user: currentUser,
    accessToken,
    refreshToken,
    threads,
    activeThreadId,
    queue,
  };
}
