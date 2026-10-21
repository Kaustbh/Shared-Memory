import { createClient, type Session, type SupabaseClient, type User as SupabaseUser } from "@supabase/supabase-js";
import { browser } from "./browser";
import type { User } from "./types";

interface Env {
  supabaseUrl: string;
  supabaseKey: string;
}

function readEnv(): Env {
  const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
  const supabaseKey =
    (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ||
    (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

  if (!supabaseUrl) {
    throw new Error("VITE_SUPABASE_URL is not configured");
  }
  if (!supabaseKey) {
    throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY is not configured");
  }
  return { supabaseUrl, supabaseKey };
}

export function mapSupabaseUser(user: SupabaseUser): User {
  return {
    id: user.id,
    email: user.email ?? null,
    plan: (user.user_metadata?.plan as string | undefined) ?? "free",
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

const storage = {
  async getItem(key: string): Promise<string | null> {
    const result = await browser.storage.local.get(key);
    const value = result[key];
    return typeof value === "string" ? value : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    await browser.storage.local.set({ [key]: value });
  },
  async removeItem(key: string): Promise<void> {
    await browser.storage.local.remove(key);
  },
};

let supabaseClient: SupabaseClient | null = null;

class AsyncMutex {
  private queue: Promise<void> = Promise.resolve();

  async runExclusive<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.queue;
    let release!: () => void;

    this.queue = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;

    try {
      return await operation();
    } finally {
      release();
    }
  }
}

const authOperationMutex = new AsyncMutex();

export function getSupabaseClient(): SupabaseClient {
  if (supabaseClient) {
    return supabaseClient;
  }

  const { supabaseUrl, supabaseKey } = readEnv();
  supabaseClient = createClient(supabaseUrl, supabaseKey, {
    auth: {
      flowType: "pkce",
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      storage,
    },
  });

  return supabaseClient;
}

export function getSupabaseAuthRedirectUrl(): string {
  return browser.identity.getRedirectURL("supabase-auth");
}

export function getSupabaseEmailRedirectUrl(): string {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const configured = env?.VITE_SUPABASE_EMAIL_REDIRECT_URL?.trim();
  if (configured) {
    return configured;
  }
  return browser.runtime.getURL("popup.html");
}

export function mapSessionToStoredUser(session: Session): User {
  return mapSupabaseUser(session.user);
}

function isLikelyAuthRejection(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const status = "status" in error ? Number((error as { status?: unknown }).status) : NaN;
  if ([401, 403, 404].includes(status)) {
    return true;
  }

  const code = "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  return ["bad_jwt", "invalid_jwt", "invalid_token", "session_not_found"].includes(code);
}

export async function getCurrentSession(): Promise<Session | null> {
  return authOperationMutex.runExclusive(async () => {
    const client = getSupabaseClient();
    const { data, error } = await client.auth.getSession();
    if (error) {
      throw new Error(error.message);
    }
    return data.session;
  });
}

export async function refreshCurrentSession(): Promise<Session | null> {
  return authOperationMutex.runExclusive(async () => {
    const { data, error } = await getSupabaseClient().auth.refreshSession();
    if (error) {
      throw new Error(error.message);
    }
    return data.session;
  });
}

export async function getVerifiedSession(): Promise<{ session: Session; user: User } | null> {
  return authOperationMutex.runExclusive(async () => {
    const client = getSupabaseClient();
    const { data, error } = await client.auth.getSession();
    if (error) {
      throw new Error(error.message);
    }

    const session = data.session;
    if (!session) {
      return null;
    }

    const { data: userData, error: userError } = await client.auth.getUser(session.access_token);
    if (userError || !userData.user) {
      if (isLikelyAuthRejection(userError)) {
        await client.auth.signOut({ scope: "local" }).catch(() => undefined);
        return null;
      }
      throw new Error(userError?.message ?? "Unable to verify authenticated user");
    }

    return {
      session,
      user: mapSupabaseUser(userData.user),
    };
  });
}

async function verifySessionTokenInternal(session: Session): Promise<User> {
  const client = getSupabaseClient();
  const { data: userData, error: userError } = await client.auth.getUser(session.access_token);
  if (userError || !userData.user) {
    if (isLikelyAuthRejection(userError)) {
      throw new Error(userError?.message ?? "Authentication expired");
    }
    throw new Error(userError?.message ?? "Unable to verify authenticated user");
  }

  return mapSupabaseUser(userData.user);
}

export async function verifySessionToken(session: Session): Promise<User> {
  return authOperationMutex.runExclusive(() => verifySessionTokenInternal(session));
}

export async function completeSupabaseAuthCode(code: string): Promise<{ session: Session; user: User } | null> {
  return authOperationMutex.runExclusive(async () => {
    const client = getSupabaseClient();
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error || !data.session) {
      throw new Error(error?.message ?? "Unable to exchange authorization code");
    }

    return {
      session: data.session,
      user: mapSupabaseUser(data.user),
    };
  });
}

export async function completeSupabaseAuthRedirect(redirectUrl: string): Promise<{ session: Session; user: User } | null> {
  return authOperationMutex.runExclusive(async () => {
    const client = getSupabaseClient();
    const url = new URL(redirectUrl);
    const fragment = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : url.hash);

    const oauthError =
      url.searchParams.get("error") ||
      url.searchParams.get("error_description") ||
      fragment.get("error") ||
      fragment.get("error_description");
    if (oauthError) {
      throw new Error(oauthError);
    }

    const code = url.searchParams.get("code");
    if (code) {
      const { data, error } = await client.auth.exchangeCodeForSession(code);
      if (error || !data.session) {
        throw new Error(error?.message ?? "Unable to exchange authorization code");
      }

      return {
        session: data.session,
        user: mapSupabaseUser(data.user), 
      };
    }

    const accessToken = fragment.get("access_token");
    const refreshToken = fragment.get("refresh_token");
    if (!accessToken || !refreshToken) {
      return null;
    }

    const { data, error } = await client.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error || !data.session) {
      throw new Error(error?.message ?? "Unable to restore session");
    }

    return {
      session: data.session,
      user: await verifySessionTokenInternal(data.session),
    };
  });
}
