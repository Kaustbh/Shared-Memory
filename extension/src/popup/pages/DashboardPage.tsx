import React, { useState } from "react";
import type { Memory, Thread, ThreadSummary, StoredQueueItem } from "../../shared/types";
import { CreateThreadModal } from "../components/CreateThreadModal";
import { CreateMemoryModal } from "../components/CreateMemoryModal";
import { QueuedEventsSheet } from "../components/QueuedEventsSheet";
import { ErrorBoundary } from "../components/ErrorBoundary";

interface DashboardPageProps {
  user: { email: string } | null;
  threads: Thread[];
  activeThread: Thread | null;
  activeThreadId: string | null;
  memories: Memory[];
  summary: ThreadSummary | null;
  queue: StoredQueueItem[];
  isCapturingEnabled: boolean;
  loading: boolean;
  error: string | null;
  localError: string | null;
  localSuccess: string | null;
  selectedMemoryIds: Set<string>;
  searchQuery: string;
  onSelectThread: (id: string) => void;
  onCreateThread: (title: string, description: string, color: string) => Promise<void>;
  onCreateMemory: (title: string, content: string) => Promise<void>;
  onToggleCapture: () => void;
  onRefresh: () => void;
  onFlushQueue: () => void;
  onCaptureSelection: () => void;
  onLogout: () => void;
  onInsert: (text: string) => void;
  onInsertMemories: () => void;
  onToggleMemory: (id: string) => void;
  onSetSelectedMemoryIds: (ids: Set<string>) => void;
}

/* ── small reusable helpers ── */
const pill = (active: boolean): React.CSSProperties =>
  active
    ? { background: "#1e1e30", border: "1px solid #ff2d78", boxShadow: "0 0 10px rgba(255,45,120,0.25)", color: "#ff2d78" }
    : { background: "rgba(20,20,34,0.5)", border: "1px solid #302840", color: "#a098b0" };

function GlassCard({ children, className = "", style = {}, onClick }: { children: React.ReactNode; className?: string; style?: React.CSSProperties; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      className={className}
      style={{
        background: "rgba(20,20,34,0.65)",
        backdropFilter: "blur(16px)",
        border: "1px solid rgba(48,40,64,0.7)",
        boxShadow: "0 4px 24px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.04)",
        borderRadius: "0.75rem",
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function CustomCheckbox({ checked, onChange }: { checked: boolean; onChange: () => void }) {
  return (
    <div
      onClick={(e) => { e.stopPropagation(); onChange(); }}
      className="flex items-center justify-center cursor-pointer transition-all flex-shrink-0"
      style={{
        width: 16,
        height: 16,
        borderRadius: 4,
        background: checked ? "#ff2d78" : "rgba(255,255,255,0.05)",
        border: checked ? "1px solid #ff2d78" : "1px solid rgba(255,255,255,0.2)",
        boxShadow: checked ? "0 0 8px rgba(255,45,120,0.4)" : "none",
        marginTop: 2,
      }}
    >
      {checked && (
        <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
        </svg>
      )}
    </div>
  );
}

interface SummarySection {
  key: string;
  label: string;
  values: string[];
}

const SUMMARY_FIELD_LABELS: Record<string, string> = {
  project_identity: "Project",
  objective: "Objective",
  current_state: "Current State",
  decisions: "Decisions",
  constraints: "Constraints",
  assumptions: "Assumptions",
  rejected_approaches: "Rejected Approaches",
  open_questions: "Open Questions",
  current_task: "Current Task",
};

function formatSummarySections(summaryText: string): SummarySection[] {
  try {
    const parsed: unknown = JSON.parse(summaryText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return [{ key: "summary", label: "Summary", values: [summaryText] }];
    }

    return Object.entries(parsed as Record<string, unknown>)
      .map(([key, value]) => {
        const values = (Array.isArray(value) ? value : [value])
          .filter((entry) => typeof entry === "string" && entry.trim())
          .map((entry) => (entry as string).trim());
        return {
          key,
          label: SUMMARY_FIELD_LABELS[key] ?? key.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
          values,
        };
      })
      .filter((section) => section.values.length > 0);
  } catch {
    return [{ key: "summary", label: "Summary", values: [summaryText] }];
  }
}

function formatSummaryForInsertion(title: string, sections: SummarySection[]): string {
  const body = sections
    .map((section) => `### ${section.label}\n${section.values.length > 1
      ? section.values.map((value) => `- ${value}`).join("\n")
      : section.values[0]}`)
    .join("\n\n");
  return `[Thread Summary - ${title}]\n\n${body}\n\n---\nWith this context in mind, please help me with:`;
}

export function DashboardPage({
  user,
  threads,
  activeThread,
  activeThreadId,
  memories,
  summary,
  queue,
  isCapturingEnabled,
  loading,
  error,
  localError,
  localSuccess,
  selectedMemoryIds,
  onSelectThread,
  onCreateThread,
  onCreateMemory,
  onToggleCapture,
  onRefresh,
  onFlushQueue,
  onCaptureSelection,
  onLogout,
  onInsert,
  onInsertMemories,
  onToggleMemory,
  onSetSelectedMemoryIds,
}: DashboardPageProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [showMemoryModal, setShowMemoryModal] = useState(false);
  const [queueSheetOpen, setQueueSheetOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [memoryModalError, setMemoryModalError] = useState<string | null>(null);
  const [threadSearch, setThreadSearch] = useState("");
  const [memorySearch, setMemorySearch] = useState("");
  
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [expandedMemories, setExpandedMemories] = useState<Set<string>>(new Set());
  const summarySections = summary?.summary_text ? formatSummarySections(summary.summary_text) : [];
  const visibleSummarySections = summaryExpanded ? summarySections : summarySections.slice(0, 3);

  function getRelativeTime(dateString: string): string {
    const timeMs = new Date(dateString).getTime();
    const deltaMins = Math.max(0, Math.round((Date.now() - timeMs) / 60000));
    if (deltaMins < 60) return `${deltaMins} min ago`;
    const deltaHours = Math.floor(deltaMins / 60);
    if (deltaHours < 24) return `${deltaHours} hr ago`;
    const deltaDays = Math.floor(deltaHours / 24);
    return `${deltaDays} d ago`;
  }

  const filteredThreads = threads.filter((t) =>
    t.title.toLowerCase().includes(threadSearch.toLowerCase())
  );
  
  const filteredMemories = memories.filter((m) => {
    if (!memorySearch) return true;
    const query = memorySearch.toLowerCase();
    return (m.title?.toLowerCase().includes(query) ?? false) || 
           (m.canonical_text?.toLowerCase().includes(query) ?? false);
  });

  const allSelected = filteredMemories.length > 0 && 
                      filteredMemories.every((m) => selectedMemoryIds.has(m.id));

  function handleToggleSelectAll() {
    if (allSelected) {
      onSetSelectedMemoryIds(new Set());
    } else {
      onSetSelectedMemoryIds(new Set(filteredMemories.map(m => m.id)));
    }
  }

  async function handleCreate(title: string, description: string, color: string) {
    setModalError(null);
    try {
      await onCreateThread(title, description, color);
      setShowModal(false);
    } catch (e) {
      setModalError(e instanceof Error ? e.message : "Failed to create thread");
    }
  }

  async function handleCreateMemory(title: string, content: string) {
    setMemoryModalError(null);
    try {
      await onCreateMemory(title, content);
      setShowMemoryModal(false);
    } catch (error) {
      setMemoryModalError(error instanceof Error ? error.message : "Failed to save memory");
    }
  }
  
  function toggleMemoryExpanded(id: string) {
    setExpandedMemories(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const displayError = localError ?? error;

  return (
    <div
      className="relative flex flex-col"
      style={{ minHeight: "100vh", background: "#0a0a12", color: "#e8e0f0" }}
    >
      {/* Create Thread Modal */}
      {showModal && (
        <CreateThreadModal
          loading={loading}
          error={modalError}
          onClose={() => { setShowModal(false); setModalError(null); }}
          onCreate={handleCreate}
        />
      )}
      {showMemoryModal && (
        <CreateMemoryModal
          loading={loading}
          error={memoryModalError}
          onClose={() => { setShowMemoryModal(false); setMemoryModalError(null); }}
          onCreate={handleCreateMemory}
        />
      )}

      {/* Drawer Overlay */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-40"
          style={{ background: "rgba(0,0,0,0.5)", backdropFilter: "blur(2px)" }}
          onClick={() => setDrawerOpen(false)}
        />
      )}

      {/* ── Sidebar Drawer ── */}
      <aside
        className="fixed h-full top-0 left-0 z-50 flex flex-col transition-transform duration-300"
        style={{
          width: 260,
          background: "rgba(14,14,22,0.97)",
          backdropFilter: "blur(20px)",
          borderRight: "1px solid rgba(48,40,64,0.6)",
          boxShadow: "4px 0 32px rgba(0,0,0,0.6)",
          transform: drawerOpen ? "translateX(0)" : "translateX(-100%)",
        }}
      >
        <div className="flex flex-col h-full py-5 overflow-y-auto">
          {/* Header */}
          <div className="px-4 mb-4 flex items-center justify-between">
            <span className="font-bold text-base" style={{ fontFamily: "Sora, sans-serif", color: "#e8e0f0" }}>
              Threads
            </span>
            <button
              className="p-1 rounded-lg transition-all hover:bg-white/10"
              style={{ color: "#5a5068" }}
              onClick={() => setDrawerOpen(false)}
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>

          {/* Thread search */}
          <div className="px-4 mb-3">
            <div className="relative">
              <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[16px]" style={{ color: "#5a5068" }}>search</span>
              <input
                className="w-full rounded-lg py-2 pl-8 pr-3 text-xs focus:outline-none transition-all"
                style={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid #302840",
                  color: "#e8e0f0",
                  fontFamily: "Inter, sans-serif",
                }}
                onFocus={(e) => { e.currentTarget.style.borderColor = "#ff2d78"; }}
                onBlur={(e) => { e.currentTarget.style.borderColor = "#302840"; }}
                placeholder="Search threads…"
                value={threadSearch}
                onChange={(e) => setThreadSearch(e.target.value)}
              />
            </div>
          </div>

          {/* Thread list */}
          <nav className="flex-1 space-y-0.5 px-2 overflow-y-auto">
            {filteredThreads.length === 0 ? (
              <p className="text-center text-xs py-4" style={{ color: "#5a5068" }}>No threads found</p>
            ) : filteredThreads.map((thread) => {
              const isActive = thread.id === activeThread?.id;
              return (
                <button
                  key={thread.id}
                  onClick={() => { onSelectThread(thread.id); setDrawerOpen(false); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left transition-all"
                  style={{
                    background: isActive ? "rgba(30,30,48,0.8)" : "transparent",
                    borderLeft: isActive ? `3px solid ${thread.color}` : "3px solid transparent",
                    color: isActive ? thread.color : "#a098b0",
                    fontWeight: isActive ? 700 : 400,
                    fontFamily: "Inter, sans-serif",
                    fontSize: "0.82rem",
                  }}
                >
                  <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: thread.color }} />
                  <span className="truncate">{thread.title}</span>
                </button>
              );
            })}
          </nav>

          {/* User card */}
          <div className="px-4 pt-4 mt-auto" style={{ borderTop: "1px solid rgba(48,40,64,0.4)" }}>
            <div className="flex items-center gap-3">
              <div
                className="w-9 h-9 rounded-full flex items-center justify-center font-bold text-sm flex-shrink-0"
                style={{ background: "#b3004e", color: "#ffe0ec", boxShadow: "0 0 10px rgba(255,45,120,0.3)" }}
              >
                {user?.email?.[0]?.toUpperCase() ?? "U"}
              </div>
              <div className="overflow-hidden">
                <p className="text-xs font-semibold truncate" style={{ fontFamily: "Space Grotesk, sans-serif", color: "#e8e0f0" }}>
                  {user?.email ?? "Signed in"}
                </p>
                <button
                  onClick={onLogout}
                  className="text-[10px] transition-colors hover:underline"
                  style={{ color: "#ff4444", fontFamily: "Space Grotesk, sans-serif" }}
                >
                  Sign out
                </button>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* ── Top App Bar ── */}
      <header
        className="fixed top-0 w-full z-30 flex items-center gap-2 px-2"
        style={{
          height: 50,
          background: "rgba(10,10,18,0.92)",
          borderBottom: "1px solid rgba(48,40,64,0.6)",
          backdropFilter: "blur(16px)",
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            onClick={() => setDrawerOpen(true)}
            className="flex-shrink-0 rounded-full p-1.5 transition-all active:scale-90 hover:bg-white/5"
          >
            <span className="material-symbols-outlined text-[22px]" style={{ color: "#ff2d78" }}>menu</span>
          </button>
          <span
            className="flex-shrink-0 font-bold text-base tracking-tight"
            style={{ color: "#ff2d78", fontFamily: "Sora, sans-serif", textShadow: "0 0 10px rgba(255,45,120,0.5)" }}
          >
            SharedMemory
          </span>
          {activeThread && (
            <div
              className="flex min-w-0 items-center gap-1.5 rounded-full px-2 py-1"
              style={{ background: "rgba(30,30,48,0.7)", border: "1px solid rgba(48,40,64,0.8)" }}
            >
              <span
                className="block flex-shrink-0 rounded-full"
                style={{ width: 6, height: 6, minWidth: 6, minHeight: 6, background: "#00ffcc" }}
              />
              <span className="min-w-0 truncate text-[10px]" style={{ color: "#a098b0", fontFamily: "Space Grotesk, sans-serif" }}>
                {activeThread.title}
              </span>
            </div>
          )}
        </div>
        <button
          onClick={() => setShowModal(true)}
          className="flex flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider transition-all active:scale-95 hover:brightness-110"
          style={{
            background: "rgba(255,45,120,0.1)",
            border: "1px solid rgba(255,45,120,0.3)",
            color: "#ff2d78",
            fontFamily: "Space Grotesk, sans-serif",
          }}
        >
          <span className="material-symbols-outlined text-[14px]">add</span>
          Thread
        </button>
      </header>

      {/* ── Main content ── */}
      <main
        className="pt-[50px] px-3 pb-8"
        style={{
          maxWidth: 480,
          margin: "0 auto",
          width: "100%",
        }}
      >
        {/* Error/Success banners */}
        {displayError && (
          <div className="mt-2 px-3 py-2 rounded-xl text-xs" style={{ background: "rgba(255,68,68,0.08)", color: "#ff6b6b", border: "1px solid rgba(255,68,68,0.2)" }}>
            {displayError}
          </div>
        )}
        {localSuccess && (
          <div className="mt-2 px-3 py-2 rounded-xl text-xs" style={{ background: "rgba(0,255,204,0.07)", color: "#00ffcc", border: "1px solid rgba(0,255,204,0.2)" }}>
            {localSuccess}
          </div>
        )}

        {/* Toolbar row */}
        <section className="mt-3 flex items-center gap-2 flex-wrap">
          <button
            onClick={onToggleCapture}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-bold transition-all active:scale-95"
            style={{ ...pill(isCapturingEnabled), fontFamily: "Space Grotesk, sans-serif" }}
          >
            {isCapturingEnabled && (
              <span className="w-1.5 h-1.5 rounded-full pulse-dot" style={{ background: "#00ffcc" }} />
            )}
            Auto-Capture {isCapturingEnabled ? "ON" : "OFF"}
          </button>

          <button
            onClick={onFlushQueue}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs transition-all hover:bg-white/5 active:scale-95"
            style={{ background: "rgba(20,20,34,0.5)", border: "1px solid #302840", color: "#a098b0", fontFamily: "Space Grotesk, sans-serif" }}
          >
            <span className="material-symbols-outlined text-[14px]">sync</span>
            Sync {queue.length > 0 && <span style={{ color: "#ff2d78" }}>({queue.length})</span>}
          </button>

          {/* Capture Manual Selection button */}
          <button
            onClick={onCaptureSelection}
            className="ml-auto flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold transition-all active:scale-95 hover:brightness-110"
            style={{
              background: "#ff2d78",
              color: "#fff",
              fontFamily: "Space Grotesk, sans-serif",
              boxShadow: "0 0 12px rgba(255,45,120,0.4)",
            }}
          >
            <span className="material-symbols-outlined text-[14px]">add</span>
            Save Selection
          </button>
        </section>

        {/* Queued Events Pill */}
        {queue.length > 0 && (
          <div className="mt-2 flex">
            <button
              onClick={() => setQueueSheetOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-bold transition-all active:scale-95 hover:brightness-110"
              style={{
                background: "rgba(20,30,40,0.6)",
                border: "1px solid rgba(0,255,204,0.2)",
                color: "#00ffcc",
                fontFamily: "Space Grotesk, sans-serif",
                boxShadow: "0 0 10px rgba(0,255,204,0.1)",
              }}
            >
              <span className="w-1.5 h-1.5 rounded-full pulse-dot" style={{ background: "#00ffcc" }} />
              {queue.length} Queued Event{queue.length === 1 ? "" : "s"}
            </button>
          </div>
        )}

        {/* ── Rolling Summary ── */}
        {activeThread && (
          <GlassCard className="mt-3 p-4 relative overflow-hidden transition-all">
            {/* pink glow */}
            <div
              className="absolute right-0 top-0 pointer-events-none"
              style={{ width: 80, height: 80, background: "rgba(255,45,120,0.12)", filter: "blur(28px)", marginRight: -20, marginTop: -20 }}
            />
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px]" style={{ color: "#ff2d78" }}>article</span>
                <h2 className="font-bold text-sm" style={{ fontFamily: "Sora, sans-serif", color: "#e8e0f0" }}>Rolling Summary</h2>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full pulse-dot" style={{ background: "#00ffcc" }} />
                  <span className="text-[9px] uppercase tracking-widest" style={{ color: "#5a5068", fontFamily: "Space Grotesk, sans-serif" }}>Live</span>
                </div>
                {summarySections.length > 0 && (
                  <button
                    onClick={() => onInsert(formatSummaryForInsertion(activeThread.title, summarySections))}
                    className="flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold transition-all active:scale-90 hover:brightness-110"
                    style={{
                      background: "rgba(255,45,120,0.12)",
                      border: "1px solid rgba(255,45,120,0.3)",
                      color: "#ff2d78",
                      fontFamily: "Space Grotesk, sans-serif",
                    }}
                  >
                    <span className="material-symbols-outlined text-[12px]">arrow_outward</span>
                    Insert
                  </button>
                )}
              </div>
            </div>
            {summarySections.length > 0 ? (
              <div>
                <div className="space-y-2.5">
                  {visibleSummarySections.map((section) => (
                    <section key={section.key}>
                      <h3 className="mb-0.5 text-[9px] font-bold uppercase tracking-wider" style={{ color: "#7ee7c5", fontFamily: "Space Grotesk, sans-serif" }}>
                        {section.label}
                      </h3>
                      {section.values.length === 1 ? (
                        <p className="whitespace-pre-wrap text-xs leading-relaxed" style={{ color: "#c4bdcf", fontFamily: "Inter, sans-serif" }}>
                          {section.values[0]}
                        </p>
                      ) : (
                        <ul className="list-disc space-y-0.5 pl-4 text-xs leading-relaxed" style={{ color: "#c4bdcf", fontFamily: "Inter, sans-serif" }}>
                          {section.values.map((value, index) => <li key={`${section.key}-${index}`}>{value}</li>)}
                        </ul>
                      )}
                    </section>
                  ))}
                </div>
                {summarySections.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setSummaryExpanded(!summaryExpanded)}
                    className="mt-2 flex w-full items-center justify-center gap-1 text-[10px] transition-colors hover:text-white"
                    style={{ color: "#7b728a", fontFamily: "Space Grotesk, sans-serif" }}
                  >
                    {summaryExpanded ? "Show less" : `Show all ${summarySections.length} sections`}
                    <span className="material-symbols-outlined text-[14px]">{summaryExpanded ? "expand_less" : "expand_more"}</span>
                  </button>
                )}
              </div>
            ) : (
              <p className="text-xs" style={{ color: "#5a5068", fontFamily: "Inter, sans-serif" }}>
                Start capturing to generate a summary…
              </p>
            )}
          </GlassCard>
        )}

        {/* ── Memories ── */}
        {activeThread && (
          <section className="mt-4">
            {/* Memories header row */}
            <div className="flex items-center gap-2 mb-2">
              <span className="material-symbols-outlined text-[18px]" style={{ color: "#ff2d78" }}>bookmark</span>
              <h2 className="font-bold text-sm" style={{ fontFamily: "Sora, sans-serif", color: "#e8e0f0" }}>Memories</h2>
              <span className="text-[10px]" style={{ color: "#5a5068", fontFamily: "Space Grotesk, sans-serif" }}>{filteredMemories.length}</span>

              {/* Select-all custom checkbox */}
              {filteredMemories.length > 0 && (
                <div 
                  className="flex items-center gap-1.5 ml-1 cursor-pointer transition-opacity hover:opacity-80" 
                  onClick={handleToggleSelectAll}
                  title={allSelected ? "Deselect all" : "Select all"}
                >
                  <CustomCheckbox checked={allSelected} onChange={handleToggleSelectAll} />
                  <span className="text-[9px] uppercase tracking-wider" style={{ color: "#5a5068", fontFamily: "Space Grotesk, sans-serif" }}>
                    All
                  </span>
                </div>
              )}

              {/* Insert selected memories */}
              {selectedMemoryIds.size > 0 && (
                <button
                  onClick={onInsertMemories}
                  className="ml-auto flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold transition-all active:scale-90 hover:brightness-110"
                  style={{
                    background: "rgba(0,255,204,0.1)",
                    border: "1px solid rgba(0,255,204,0.25)",
                    color: "#00ffcc",
                    fontFamily: "Space Grotesk, sans-serif",
                  }}
                >
                  <span className="material-symbols-outlined text-[12px]">arrow_outward</span>
                  Insert ({selectedMemoryIds.size})
                </button>
              )}
            </div>

            {/* Memory search and manual creation */}
            <div className="mb-3 flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <span className="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[15px]" style={{ color: "#5a5068" }}>search</span>
                <input
                  className="w-full rounded-xl py-2 pl-8 pr-3 text-xs focus:outline-none transition-all"
                  style={{
                    background: "rgba(20,20,34,0.6)",
                    border: "1px solid #302840",
                    color: "#e8e0f0",
                    fontFamily: "Inter, sans-serif",
                  }}
                  onFocus={(e) => { e.currentTarget.style.borderColor = "#ff2d78"; e.currentTarget.style.boxShadow = "0 0 8px rgba(255,45,120,0.15)"; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = "#302840"; e.currentTarget.style.boxShadow = "none"; }}
                  placeholder="Search memories…"
                  value={memorySearch}
                  onChange={(e) => setMemorySearch(e.target.value)}
                />
              </div>
              <button
                onClick={() => { setMemoryModalError(null); setShowMemoryModal(true); }}
                className="flex flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 py-2 text-[10px] font-bold uppercase tracking-wider transition-all active:scale-95 hover:brightness-110"
                style={{
                  background: "rgba(255,45,120,0.1)",
                  border: "1px solid rgba(255,45,120,0.3)",
                  color: "#ff2d78",
                  fontFamily: "Space Grotesk, sans-serif",
                }}
              >
                <span className="material-symbols-outlined text-[14px]">add</span>
                Create Memory
              </button>
            </div>

            {filteredMemories.length === 0 ? (
              <GlassCard className="p-6 text-center">
                <span className="material-symbols-outlined text-[32px] mb-2 block" style={{ color: "#302840" }}>memory</span>
                <p className="text-xs" style={{ color: "#5a5068", fontFamily: "Inter, sans-serif" }}>No memories found.</p>
              </GlassCard>
            ) : (
              <div className="space-y-2">
                {filteredMemories.map((memory) => {
                  const selected = selectedMemoryIds.has(memory.id);
                  const isExpanded = expandedMemories.has(memory.id);
                  return (
                    <GlassCard
                      key={memory.id}
                      className="p-3 transition-all cursor-pointer group"
                      onClick={() => toggleMemoryExpanded(memory.id)}
                      style={{
                        border: selected ? "1px solid rgba(255,45,120,0.15)" : "1px solid rgba(48,40,64,0.4)",
                        background: selected ? "rgba(255,45,120,0.02)" : "rgba(20,20,34,0.4)",
                      }}
                    >
                      <div className="flex items-start gap-2.5">
                        <CustomCheckbox checked={selected} onChange={() => onToggleMemory(memory.id)} />
                        
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-1 mb-0.5">
                            <h4 className="font-bold text-xs leading-snug pt-0.5" style={{ fontFamily: "Sora, sans-serif", color: "#e8e0f0" }}>
                              {memory.title ?? "Memory"}
                            </h4>
                            <div className="flex items-center gap-1">
                               <button
                                onClick={(e) => { e.stopPropagation(); onInsert(`• ${memory.title}: ${memory.canonical_text}`); }}
                                className="flex-shrink-0 flex items-center rounded p-1 transition-all hover:bg-white/10"
                                style={{ color: "#5a5068" }}
                                title="Insert into chat"
                              >
                                <span className="material-symbols-outlined text-[14px]">arrow_outward</span>
                              </button>
                            </div>
                          </div>
                          <p 
                            className={`text-[11px] leading-relaxed transition-all ${isExpanded ? "" : "line-clamp-2"}`} 
                            style={{ color: "#807890", fontFamily: "Inter, sans-serif" }}
                          >
                            {memory.canonical_text}
                          </p>
                          {(memory.canonical_text?.length ?? 0) > 100 && (
                             <div className="mt-1 flex justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                <span className="material-symbols-outlined text-[14px] text-primary transition-colors">
                                  {isExpanded ? "expand_less" : "expand_more"}
                                </span>
                             </div>
                          )}
                        </div>
                      </div>
                    </GlassCard>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Empty state — no thread */}
        {!activeThread && threads.length > 0 && (
          <div className="mt-10 text-center">
            <span className="material-symbols-outlined text-[40px] block mb-3" style={{ color: "#302840" }}>folder_open</span>
            <p className="text-xs mb-3" style={{ color: "#5a5068", fontFamily: "Inter, sans-serif" }}>Select a thread from the sidebar</p>
            <button
              onClick={() => setDrawerOpen(true)}
              className="px-4 py-2 rounded-xl text-xs font-bold transition-all active:scale-95 hover:brightness-110"
              style={{ background: "rgba(255,45,120,0.1)", border: "1px solid rgba(255,45,120,0.3)", color: "#ff2d78", fontFamily: "Space Grotesk, sans-serif" }}
            >
              Open Threads
            </button>
          </div>
        )}
      </main>

      {/* ── Queued Events Bottom Sheet ── */}
      {queueSheetOpen && (
        <ErrorBoundary fallback={<div className="fixed inset-0 z-50 bg-red-900 text-white p-4">Error loading queue. Check console.</div>}>
          <QueuedEventsSheet
            queue={queue}
            threads={threads}
            activeThreadId={activeThreadId}
            onClose={() => setQueueSheetOpen(false)}
          />
        </ErrorBoundary>
      )}
    </div>
  );
}
