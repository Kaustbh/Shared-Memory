import type { Memory } from "./types";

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

