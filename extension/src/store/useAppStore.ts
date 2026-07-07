import { create } from "zustand";
import { browser } from "../shared/browser";
import type { BackgroundState, Memory, Thread, ThreadSummary, User, StoredQueueItem } from "../shared/types";

interface AppState {
  apiBaseUrl: string;
  authenticated: boolean;
  user: User | null;
  threads: Thread[];
  activeThreadId: string | null;
  queue: StoredQueueItem[];
  memories: Memory[];
  summary: ThreadSummary | null;
  searchQuery: string;
  loading: boolean;
  error: string | null;
  setPartial: (state: Partial<AppState>) => void;
  refreshState: () => Promise<void>;
  setSearchQuery: (value: string) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  apiBaseUrl: "",
  authenticated: false,
  user: null,
  threads: [],
  activeThreadId: null,
  queue: [],
  memories: [],
  summary: null,
  searchQuery: "",
  loading: false,
  error: null,
  setPartial: (state) => set(state),
  refreshState: async () => {
    set({ loading: true, error: null });
    try {
      const response = await browser.runtime.sendMessage({ type: "state/get" });
      if (response?.ok && response.state) {
        const state = response.state as BackgroundState;
        set({
          apiBaseUrl: state.apiBaseUrl,
          authenticated: state.authenticated,
          user: state.user,
          threads: state.threads,
          activeThreadId: state.activeThreadId,
          queue: state.queue,
          loading: false,
          error: null,
        });
        return;
      }
      set({ loading: false, error: response?.error ?? "Unable to load state" });
    } catch (error) {
      set({ loading: false, error: error instanceof Error ? error.message : "Unable to load state" });
    }
  },
  setSearchQuery: (value) => set({ searchQuery: value }),
}));

