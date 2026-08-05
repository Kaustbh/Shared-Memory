import type { TokenPair, Thread, Memory, ThreadSummary } from "./types";

export interface ApiClientState {
  apiBaseUrl: string;
  accessToken: string | null;
  refreshToken: string | null;
}

export async function apiRequest<T>(
  state: ApiClientState,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  if (!state.apiBaseUrl) {
    throw new Error("API base URL is not configured");
  }
  const headers = new Headers(init.headers ?? {});
  headers.set("Content-Type", "application/json");
  if (state.accessToken) {
    headers.set("Authorization", `Bearer ${state.accessToken}`);
  }
  const response = await fetch(new URL(path, state.apiBaseUrl).toString(), {
    ...init,
    headers,
  });
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(errorText || `Request failed with status ${response.status}`);
  }
  return (await response.json()) as T;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  email: string;
  password: string;
}

export interface ThreadCreatePayload {
  title: string;
  description?: string;
  color: string;
}

export interface SelectionPayload {
  thread_id: string;
  source_site?: string | null;
  source_url?: string | null;
  selected_text: string;
  selection_hash: string;
}

export interface TurnPayload {
  thread_id: string;
  source_site: string;
  source_url?: string | null;
  prompt_text: string;
  reply_text: string;
  prompt_hash: string;
  reply_hash: string;
  capture_method?: string;
  is_partial?: boolean;
  captured_at: string;
  response_completed_at?: string | null;
}

export interface CaptureAck {
  id: string;
  status: string;
  correlation_id: string;
}

export interface SearchResult {
  memory: Memory;
  score: number;
}

export interface SearchResponse {
  items: SearchResult[];
}

