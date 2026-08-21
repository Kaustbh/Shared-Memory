import type { Thread, TokenPair } from "./types";

export type MessageRequest =
  | { type: "state/get" }
  | { type: "settings/save"; apiBaseUrl: string }
  | { type: "auth/register"; email: string; password: string }
  | { type: "auth/login"; email: string; password: string }
  | { type: "auth/google" }
  | { type: "auth/logout" }
  | { type: "threads/list" }
  | { type: "threads/create"; title: string; description?: string; color: string }
  | { type: "threads/select"; threadId: string }
  | { type: "memory/create"; threadId: string; title: string; content: string }
  | { type: "capture/turn"; payload: unknown }
  | { type: "capture/selection"; payload: unknown }
  | { type: "queue/flush" }
  | { type: "selection/current" }
  | { type: "insertion/insert"; text: string }
  | { type: "memories/search"; query: string; threadId?: string | null; memoryType?: string | null }
  | { type: "thread/summary"; threadId: string }
  | { type: "thread/memories"; threadId: string }
  | { type: "permissions/request"; apiBaseUrl: string };

export type MessageResponse =
  | { ok: true; state?: unknown; tokenPair?: TokenPair; threads?: Thread[]; result?: unknown; text?: string }
  | { ok: false; error: string };
