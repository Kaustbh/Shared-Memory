import React, { useEffect, useState } from "react";

interface CreateMemoryModalProps {
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onCreate: (title: string, content: string) => Promise<void>;
}

export function CreateMemoryModal({ loading, error, onClose, onCreate }: CreateMemoryModalProps) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loading) onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [loading, onClose]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || !content.trim() || loading) return;
    await onCreate(title.trim(), content.trim());
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: "rgba(0,0,0,0.72)", backdropFilter: "blur(6px)" }}
      onClick={(event) => { if (event.target === event.currentTarget && !loading) onClose(); }}
    >
      <div
        className="relative w-full flex flex-col shadow-2xl"
        style={{
          maxWidth: 360,
          margin: "0 12px",
          background: "rgba(18, 19, 26, 0.97)",
          backdropFilter: "blur(24px)",
          border: "1px solid rgba(255,45,120,0.2)",
          borderRadius: "1.25rem",
          boxShadow: "0 0 40px rgba(255,45,120,0.1), 0 20px 60px rgba(0,0,0,0.6)",
        }}
      >
        <div className="flex items-start justify-between p-5 pb-3">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
              style={{ border: "2px solid #ff2d78", boxShadow: "0 0 12px rgba(255,45,120,0.35)" }}
            >
              <span className="material-symbols-outlined" style={{ color: "#ff2d78" }}>bookmark_add</span>
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight" style={{ fontFamily: "Sora, sans-serif" }}>
                Create Memory
              </h2>
              <p className="text-[10px] leading-snug mt-0.5" style={{ color: "#6b7280" }}>
                Save a thought to this thread.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            type="button"
            disabled={loading}
            className="rounded-lg p-1 transition-colors hover:bg-white/10 disabled:opacity-50"
            style={{ color: "#6b7280" }}
            aria-label="Close"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="px-5 space-y-3">
            {error && (
              <div className="text-xs py-2 px-3 rounded-lg" style={{ background: "rgba(255,68,68,0.1)", color: "#ff6b6b", border: "1px solid rgba(255,68,68,0.25)" }}>
                {error}
              </div>
            )}

            <div>
              <label className="block text-[9px] font-bold tracking-widest mb-1.5 uppercase" style={{ color: "#5a5068", fontFamily: "Space Grotesk, sans-serif" }} htmlFor="memory-title">
                Title
              </label>
              <input
                id="memory-title"
                className="w-full rounded-xl py-2.5 px-3 text-sm focus:outline-none transition-all"
                style={{ background: "#1a1c24", border: "1px solid #2d303a", color: "#e5e7eb", fontFamily: "Inter, sans-serif", fontSize: "0.8rem" }}
                placeholder="Enter a title for this memory..."
                maxLength={50}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                autoFocus
                required
              />
              <div className="flex justify-end mt-0.5">
                <span style={{ fontSize: "0.6rem", color: "#374151" }}>{title.length} / 50</span>
              </div>
            </div>

            <div>
              <label className="block text-[9px] font-bold tracking-widest mb-1.5 uppercase" style={{ color: "#5a5068", fontFamily: "Space Grotesk, sans-serif" }} htmlFor="memory-content">
                Content
              </label>
              <textarea
                id="memory-content"
                className="w-full rounded-xl py-2.5 px-3 text-sm focus:outline-none transition-all resize-none"
                style={{ background: "#1a1c24", border: "1px solid #2d303a", color: "#e5e7eb", fontFamily: "Inter, sans-serif", fontSize: "0.8rem" }}
                placeholder="Write the information you want to remember..."
                rows={5}
                maxLength={1000}
                value={content}
                onChange={(event) => setContent(event.target.value)}
                required
              />
              <div className="flex justify-end mt-0.5">
                <span style={{ fontSize: "0.6rem", color: "#374151" }}>{content.length} / 1000</span>
              </div>
            </div>
          </div>

          <div className="flex gap-2 p-5 pt-4" style={{ borderTop: "1px solid rgba(45,48,58,0.8)", marginTop: 12 }}>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="flex-1 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all hover:bg-white/5 disabled:opacity-50"
              style={{ border: "1px solid #2d303a", color: "#6b7280", fontFamily: "Space Grotesk, sans-serif" }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !title.trim() || !content.trim()}
              className="flex-[2] py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ background: "#ff2d78", color: "white", fontFamily: "Space Grotesk, sans-serif", boxShadow: "0 4px 20px rgba(255,45,120,0.3)" }}
            >
              {loading ? (
                <>
                  <span className="animate-spin inline-block h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent" />
                  Saving memory...
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[15px]">bookmark_add</span>
                  Save Memory
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
