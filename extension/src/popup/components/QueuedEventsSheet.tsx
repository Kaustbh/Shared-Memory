import React from "react";
import type { StoredQueueItem, Thread } from "../../shared/types";

interface QueuedEventsSheetProps {
  queue: StoredQueueItem[];
  threads: Thread[];
  activeThreadId: string | null;
  onClose: () => void;
}

function getRelativeTime(dateString: string): string {
  try {
    const timeMs = new Date(dateString).getTime();
    if (isNaN(timeMs)) return "Unknown time";
    const deltaMins = Math.max(0, Math.round((Date.now() - timeMs) / 60000));
    if (deltaMins < 60) return `${deltaMins} min ago`;
    const deltaHours = Math.floor(deltaMins / 60);
    if (deltaHours < 24) return `${deltaHours} hr ago`;
    const deltaDays = Math.floor(deltaHours / 24);
    return `${deltaDays} d ago`;
  } catch {
    return "Unknown time";
  }
}

export function QueuedEventsSheet({ queue, threads, activeThreadId, onClose }: QueuedEventsSheetProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ WebkitFontSmoothing: "antialiased" }}>
      {/* Dim Overlay */}
      <div
        className="absolute inset-0 transition-opacity"
        style={{ background: "rgba(0,0,0,0.72)", backdropFilter: "blur(6px)" }}
        onClick={onClose}
      />
      
      {/* Modal Content */}
      <div
        className="relative w-full flex flex-col shadow-2xl transition-all"
        style={{
          maxWidth: 400,
          margin: "0 12px",
          background: "rgba(18, 19, 26, 0.97)",
          backdropFilter: "blur(24px)",
          border: "1px solid rgba(255,45,120,0.2)",
          borderRadius: "1.25rem",
          boxShadow: "0 0 40px rgba(255,45,120,0.1), 0 20px 60px rgba(0,0,0,0.6)",
          maxHeight: "80vh",
        }}
      >
        {/* Header */}
        <div className="flex items-start justify-between p-5 pb-3 border-b" style={{ borderColor: "rgba(48,40,64,0.5)" }}>
          <div className="flex flex-col">
            <h3 className="font-bold text-sm flex items-center gap-2" style={{ fontFamily: "Sora, sans-serif", color: "#e8e0f0" }}>
              Queued events
              <span className="px-1.5 py-0.5 rounded-full text-[10px]" style={{ background: "rgba(0,255,204,0.1)", color: "#00ffcc" }}>
                {queue.length}
              </span>
            </h3>
            <p className="text-[10px] mt-0.5" style={{ color: "#a098b0", fontFamily: "Inter, sans-serif" }}>
              Captures waiting to be added to this workspace
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 transition-colors flex items-center justify-center -mt-1 -mr-1"
          >
            <span className="material-symbols-outlined text-[18px]" style={{ color: "#a098b0" }}>close</span>
          </button>
        </div>

        {/* Queue List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2 pb-8">
          {queue.map((item, index) => {
            if (!item || typeof item !== "object") return null;
            
            const isTurn = item.kind === "turn";
            const isSelection = item.kind === "selection";
            
            // Extract safely
            let preview = "";
            let sourceSite = "Unknown site";
            let itemThreadId = "";
            
            try {
              if (item.payload && typeof item.payload === "object") {
                const p = item.payload as Record<string, any>;
                itemThreadId = String(p.thread_id || "");
                if (isTurn) {
                  preview = String(p.prompt_text || p.user_message || p.reply_text || p.assistant_message || "");
                  sourceSite = String(p.source_site || "AI Chat");
                } else if (isSelection) {
                  preview = String(p.selected_text || "");
                  sourceSite = String(p.source_site || "Current page");
                }
              }
            } catch {
              // Ignore payload parsing errors safely
            }

            const belongsToActive = itemThreadId === activeThreadId;
            const targetThread = threads.find(t => t.id === itemThreadId);

            return (
              <div 
                key={item.id || index} 
                className="p-3 rounded-xl transition-all" 
                style={{ 
                  background: "rgba(25,25,40,0.5)", 
                  border: "1px solid rgba(48,40,64,0.6)",
                  boxShadow: "0 2px 8px rgba(0,0,0,0.2)"
                }}
              >
                <div className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined text-[16px] mt-0.5 flex-shrink-0" style={{ color: isTurn ? "#00ffcc" : "#ff2d78" }}>
                    {isTurn ? "forum" : "text_snippet"}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 mb-1">
                      <h4 className="font-bold text-xs" style={{ fontFamily: "Sora, sans-serif", color: "#e8e0f0" }}>
                        {isTurn ? "Captured conversation" : "Saved text"}
                      </h4>
                    </div>
                    
                    <div className="flex items-center gap-1 mb-1.5 text-[10px]" style={{ color: "#a098b0", fontFamily: "Space Grotesk, sans-serif" }}>
                      <span className="capitalize truncate max-w-[100px] inline-block">{sourceSite}</span>
                      <span className="opacity-50 flex-shrink-0">•</span>
                      <span className="flex-shrink-0">{getRelativeTime(item.createdAt)}</span>
                    </div>
                    
                    {!belongsToActive && targetThread && (
                      <div className="mb-1.5 text-[10px] flex items-center gap-1" style={{ color: "#ffb84d" }}>
                        <span className="font-bold">Thread:</span> 
                        <span className="truncate">{targetThread.title}</span>
                      </div>
                    )}
                    
                    {preview && (
                      <p className="text-[11px] line-clamp-2 leading-relaxed italic" style={{ color: "#807890", fontFamily: "Inter, sans-serif" }}>
                        “{preview}”
                      </p>
                    )}
                    
                    <div className="mt-2.5 text-[10px] font-bold tracking-wider uppercase flex items-center gap-1" style={{ color: item.attempts > 0 ? "#ff6b6b" : "#5a5068" }}>
                      {item.attempts > 0 ? (
                        <>
                          <span className="material-symbols-outlined text-[12px]">error</span>
                          Retrying · attempt {item.attempts + 1}
                        </>
                      ) : (
                        <>
                          <span className="material-symbols-outlined text-[12px]">hourglass_empty</span>
                          Waiting to sync
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
