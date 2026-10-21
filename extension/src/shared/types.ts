export type SiteName = "chatgpt" | "claude" | "gemini" | "unknown";

export interface User {
  id: string;
  email: string | null;
  plan: string;
  created_at: string;
  updated_at: string;
}

export interface Thread {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  status: string;
  color: string;
  created_at: string;
  updated_at: string;
}

export interface Memory {
  id: string;
  thread_id: string;
  user_id: string;
  title: string;
  canonical_text: string;
  structured_payload_json: Record<string, unknown> | null;
  normalized_text: string;
  status: string;
  first_seen_at: string;
  last_updated_at: string;
  current_version: number;
  created_at: string;
  updated_at: string;
}

export interface ThreadSummary {
  id: string;
  thread_id: string;
  summary_text: string;
  version: number;
  based_on_turn_cursor: string | null;
  created_at: string;
  updated_at: string;
}

export interface ThreadContext {
  summary: ThreadSummary | null;
  memories: Memory[];
  total_count: number;
  next_cursor: string | null;
}

export interface MemoryPage {
  items: Memory[];
  next_cursor: string | null;
}

export interface ApiSettings {
  apiBaseUrl: string;
}

export interface StoredQueueItem {
  id: string;
  kind: "turn" | "selection";
  payload: any;
  createdAt: string;
  attempts: number;
}

export interface BackgroundState {
  apiBaseUrl: string;
  authenticated: boolean;
  user: User | null;
  threads: Thread[];
  activeThreadId: string | null;
  queue: StoredQueueItem[];
}

