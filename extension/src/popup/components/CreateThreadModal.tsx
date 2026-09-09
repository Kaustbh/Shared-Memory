import React, { useEffect, useState } from "react";

const THREAD_COLORS = [
  { value: "#ff2d78" },
  { value: "#ea580c" },
  { value: "#eab308" },
  { value: "#14b8a6" },
  { value: "#06b6d4" },
  { value: "#9333ea" },
  { value: "#6b7280" },
];

interface CreateThreadModalProps {
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onCreate: (title: string, description: string, color: string) => Promise<void>;
}

export function CreateThreadModal({ loading, error, onClose, onCreate }: CreateThreadModalProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedColor, setSelectedColor] = useState(THREAD_COLORS[0].value);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    await onCreate(title.trim(), description.trim(), selectedColor);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: "rgba(0,0,0,0.72)", backdropFilter: "blur(6px)" }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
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
        {/* Header */}
        <div className="flex items-start justify-between p-5 pb-3">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
              style={{
                border: "2px solid #ff2d78",
                boxShadow: "0 0 12px rgba(255,45,120,0.35)",
              }}
            >
              <svg className="h-5 w-5" style={{ color: "#ff2d78" }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path d="M12 4v16m8-8H4" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" />
              </svg>
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-tight" style={{ fontFamily: "Sora, sans-serif" }}>
                Create New Thread
              </h2>
              <p className="text-[10px] leading-snug mt-0.5" style={{ color: "#6b7280" }}>
                A dedicated space for memories.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            type="button"
            className="rounded-lg p-1 transition-colors hover:bg-white/10"
            style={{ color: "#6b7280" }}
          >
            <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
            </svg>
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit}>
          <div className="px-5 space-y-3">
            {/* Error */}
            {error && (
              <div className="text-xs py-2 px-3 rounded-lg" style={{ background: "rgba(255,68,68,0.1)", color: "#ff6b6b", border: "1px solid rgba(255,68,68,0.25)" }}>
                {error}
              </div>
            )}

            {/* Thread Name */}
            <div>
              <label className="block text-[9px] font-bold tracking-widest mb-1.5 uppercase" style={{ color: "#5a5068", fontFamily: "Space Grotesk, sans-serif" }}>
                Thread Name
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <svg className="h-3.5 w-3.5" style={{ color: "#ff2d78" }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                  </svg>
                </div>
                <input
                  className="w-full rounded-xl py-2.5 pl-9 pr-3 text-sm focus:outline-none transition-all"
                  style={{
                    background: "#1a1c24",
                    border: "1px solid #2d303a",
                    color: "#e5e7eb",
                    fontFamily: "Inter, sans-serif",
                    fontSize: "0.8rem",
                  }}
                  onFocus={(e) => { e.currentTarget.style.borderColor = "#ff2d78"; e.currentTarget.style.boxShadow = "0 0 8px rgba(255,45,120,0.25)"; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = "#2d303a"; e.currentTarget.style.boxShadow = "none"; }}
                  placeholder="e.g., LangGraph Research"
                  maxLength={60}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  autoFocus
                  required
                />
              </div>
              <div className="flex justify-end mt-0.5">
                <span style={{ fontSize: "0.6rem", color: "#374151" }}>{title.length} / 60</span>
              </div>
            </div>

            {/* Description */}
            <div>
              <label className="block text-[9px] font-bold tracking-widest mb-1.5 uppercase" style={{ color: "#5a5068", fontFamily: "Space Grotesk, sans-serif" }}>
                Description <span style={{ color: "#374151", textTransform: "none" }}>(optional)</span>
              </label>
              <div className="relative">
                <div className="absolute top-2.5 left-3 pointer-events-none">
                  <svg className="h-3.5 w-3.5" style={{ color: "#34d399" }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
                  </svg>
                </div>
                <textarea
                  className="w-full rounded-xl py-2.5 pl-9 pr-3 text-sm focus:outline-none transition-all resize-none"
                  style={{
                    background: "#1a1c24",
                    border: "1px solid #2d303a",
                    color: "#e5e7eb",
                    fontFamily: "Inter, sans-serif",
                    fontSize: "0.8rem",
                  }}
                  onFocus={(e) => { e.currentTarget.style.borderColor = "#ff2d78"; e.currentTarget.style.boxShadow = "0 0 8px rgba(255,45,120,0.2)"; }}
                  onBlur={(e) => { e.currentTarget.style.borderColor = "#2d303a"; e.currentTarget.style.boxShadow = "none"; }}
                  placeholder="Describe the purpose of this thread..."
                  rows={2}
                  maxLength={200}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <div className="flex justify-end mt-0.5">
                <span style={{ fontSize: "0.6rem", color: "#374151" }}>{description.length} / 200</span>
              </div>
            </div>

            {/* Color Picker */}
            <div>
              <label className="block text-[9px] font-bold tracking-widest mb-2 uppercase" style={{ color: "#5a5068", fontFamily: "Space Grotesk, sans-serif" }}>
                Color
              </label>
              <div className="flex items-center gap-2">
                {THREAD_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() => setSelectedColor(c.value)}
                    className="w-6 h-6 rounded-full transition-all active:scale-90 flex-shrink-0"
                    style={{
                      background: c.value,
                      border: selectedColor === c.value ? "2px solid white" : "1px solid rgba(255,255,255,0.1)",
                      boxShadow: selectedColor === c.value ? `0 0 0 2px rgba(0,0,0,0.6), 0 0 0 4px ${c.value}` : "none",
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Auto-organize callout */}
            <div
              className="flex gap-2.5 rounded-xl p-3"
              style={{ background: "rgba(52,211,153,0.05)", border: "1px solid rgba(52,211,153,0.2)" }}
            >
              <svg className="h-4 w-4 flex-shrink-0 mt-0.5" style={{ color: "#34d399" }} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-7.714 2.143L11 21l-2.286-6.857L1 12l7.714-2.143L11 3z" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
              </svg>
              <div>
                <p className="text-xs font-semibold" style={{ color: "#34d399", fontFamily: "Sora, sans-serif" }}>Auto-Organize Enabled</p>
                <p style={{ fontSize: "0.65rem", color: "#6b7280", lineHeight: 1.4 }}>
                  SharedMemory will auto-summarize and create memories.
                </p>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex gap-2 p-5 pt-4" style={{ borderTop: "1px solid rgba(45,48,58,0.8)", marginTop: 12 }}>
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-all hover:bg-white/5"
              style={{
                border: "1px solid #2d303a",
                color: "#6b7280",
                fontFamily: "Space Grotesk, sans-serif",
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !title.trim()}
              className="flex-[2] py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed"
              style={{
                background: "#ff2d78",
                color: "white",
                fontFamily: "Space Grotesk, sans-serif",
                boxShadow: "0 4px 20px rgba(255,45,120,0.3)",
              }}
            >
              {loading ? (
                <svg className="animate-spin h-3.5 w-3.5" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
              ) : (
                <>
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path d="M12 4v16m8-8H4" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" />
                  </svg>
                  Create Thread
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
