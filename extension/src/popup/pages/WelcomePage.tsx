import React, { useEffect, useRef, useState } from "react";
import { CreateThreadModal } from "../components/CreateThreadModal";

interface WelcomePageProps {
  loading: boolean;
  error: string | null;
  onCreateThread: (title: string, description: string, color: string) => Promise<void>;
  onLogout?: () => void;
}

export function WelcomePage({ loading, error, onCreateThread, onLogout }: WelcomePageProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [showModal, setShowModal] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  async function handleCreate(title: string, description: string, color: string) {
    setModalError(null);
    try {
      await onCreateThread(title, description, color);
      setShowModal(false);
    } catch (e) {
      setModalError(e instanceof Error ? e.message : "Failed to create thread");
    }
  }

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (bodyRef.current) {
        const x = e.clientX;
        const y = e.clientY;
        bodyRef.current.style.background = `
          radial-gradient(circle at ${x}px ${y}px, rgba(255, 45, 120, 0.05) 0%, transparent 45%),
          radial-gradient(circle at 50% 50%, rgba(20, 20, 34, 0.5) 0%, rgba(11, 19, 38, 1) 100%)
        `;
      }
    };
    window.addEventListener("mousemove", handleMouseMove);
    return () => window.removeEventListener("mousemove", handleMouseMove);
  }, []);

  return (
    <div
      ref={bodyRef}
      className="relative flex flex-col min-h-screen overflow-hidden"
      style={{
        background: "radial-gradient(circle at 50% 50%, rgba(20,20,34,0.5) 0%, rgba(11,19,38,1) 100%)",
        backgroundImage: `
          radial-gradient(circle at 50% 50%, rgba(20, 20, 34, 0.5) 0%, rgba(11, 19, 38, 1) 100%),
          linear-gradient(rgba(0, 255, 204, 0.02) 1px, transparent 1px),
          linear-gradient(90deg, rgba(0, 255, 204, 0.02) 1px, transparent 1px)
        `,
        backgroundSize: "100% 100%, 40px 40px, 40px 40px",
        color: "#e8e0f0",
        fontFamily: "Inter, sans-serif",
      }}
    >
      {/* Modal */}
      {showModal && (
        <CreateThreadModal
          loading={loading}
          error={modalError ?? error}
          onClose={() => { setShowModal(false); setModalError(null); }}
          onCreate={handleCreate}
        />
      )}

      {/* Scan line animation */}
      <div className="scan-line" />

      {/* Top App Bar */}
      <header
        className="flex justify-between items-center w-full px-6 h-14 z-20 border-b"
        style={{
          background: "rgba(15,15,26,0.95)",
          borderColor: "rgba(48,40,64,0.7)",
        }}
      >
        <div className="flex items-center gap-2">
          <span
            className="material-symbols-outlined text-primary text-[28px]"
            style={{ fontVariationSettings: "'FILL' 1", textShadow: "0 0 8px #ff2d78" }}
          >
            memory
          </span>
          <span
            className="font-headline text-xl font-bold tracking-tight"
            style={{ color: "#ff2d78", textShadow: "0 0 8px #ff2d78" }}
          >
            SharedMemory
          </span>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-grow flex flex-col items-center justify-center relative px-6 py-4 overflow-hidden"
        style={{ background: "transparent" }}
      >

        {/* Neural Network Illustration */}
        <div className="mb-6 relative float-anim">
          <div
            className="absolute inset-0 rounded-full"
            style={{
              background: "rgba(255,45,120,0.15)",
              filter: "blur(60px)",
              transform: "scale(1.4)",
            }}
          />
          <NeuralNetworkSVG />
        </div>

        {/* Welcome Text */}
        <div className="space-y-3 mb-8 text-center">
          <h1
            className="font-headline font-extrabold tracking-tighter"
            style={{
              fontSize: "2rem",
              color: "#ffffff",
              textShadow: "0 0 20px rgba(255,255,255,0.3), 0 0 40px rgba(255,45,120,0.2)",
              lineHeight: 1.1,
            }}
          >
            Welcome to SharedMemory
          </h1>
          <p
            className="font-body font-light leading-relaxed max-w-xs mx-auto"
            style={{ color: "#a098b0", fontSize: "0.95rem" }}
          >
            Your conversations become{" "}
            <span style={{ color: "#00ffcc", fontWeight: 500 }}>organized memories</span>
            . Let's start mapping your cognitive workspace.
          </p>
          <div className="pt-2">
            {/* <p
              className="font-label uppercase tracking-[0.2em]"
              style={{ fontSize: "0.65rem", color: "#5a5068" }}
            >
              Create your first thread to begin.
            </p> */}
          </div>
        </div>

        {/* Fixed action area: Create + Sign Out (pinned to bottom center to avoid scrolling) */}
        <div
          style={{
            position: "absolute",
            left: "50%",
            bottom: 18,
            transform: "translateX(-50%)",
            zIndex: 30,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 10,
            width: "100%",
            pointerEvents: "auto",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            <button
              onClick={() => setShowModal(true)}
              className="neon-pink-btn group flex items-center gap-3 active:scale-95 transition-transform"
              style={{
                padding: "12px 28px",
                borderRadius: "9999px",
                background: "rgba(28,28,48,0.8)",
                border: "1px solid rgba(255,45,120,0.5)",
                boxShadow: "inset 0 0 12px rgba(255,45,120,0.1)",
                cursor: "pointer",
                minWidth: 220,
                display: "flex",
                justifyContent: "center",
              }}
            >
              <span
                className="material-symbols-outlined text-primary"
                style={{ fontSize: "20px", fontVariationSettings: "'FILL' 0" }}
              >
                add_circle
              </span>
              <span
                className="font-label font-bold uppercase tracking-widest"
                style={{ fontSize: "0.85rem", color: "#e8e0f0" }}
              >
                Create Thread
              </span>
            </button>

            <button
              onClick={() => {
                try {
                  onLogout?.();
                } catch {
                  // ignore
                }
              }}
              className="text-sm transition-colors"
              style={{ color: "#ff4444", fontFamily: "Space Grotesk, sans-serif" }}
            >
              Sign Out
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

function NeuralNetworkSVG() {
  return (
    <svg
      width="220"
      height="200"
      viewBox="0 0 220 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ position: "relative", zIndex: 1 }}
    >
      {/* Background glow rings */}
      <circle cx="110" cy="100" r="80" stroke="rgba(255,45,120,0.07)" strokeWidth="1" />
      <circle cx="110" cy="100" r="60" stroke="rgba(0,255,204,0.05)" strokeWidth="1" />
      <circle cx="110" cy="100" r="40" stroke="rgba(255,45,120,0.08)" strokeWidth="1" />

      {/* Connection lines - outer to mid */}
      <line x1="30" y1="40" x2="80" y2="72" stroke="rgba(255,45,120,0.25)" strokeWidth="1" />
      <line x1="30" y1="100" x2="80" y2="100" stroke="rgba(0,255,204,0.2)" strokeWidth="1" />
      <line x1="30" y1="160" x2="80" y2="128" stroke="rgba(255,45,120,0.2)" strokeWidth="1" />
      <line x1="190" y1="40" x2="140" y2="72" stroke="rgba(255,45,120,0.2)" strokeWidth="1" />
      <line x1="190" y1="100" x2="140" y2="100" stroke="rgba(0,255,204,0.25)" strokeWidth="1" />
      <line x1="190" y1="160" x2="140" y2="128" stroke="rgba(255,45,120,0.25)" strokeWidth="1" />

      {/* Connection lines - mid to center */}
      <line x1="80" y1="72" x2="110" y2="100" stroke="rgba(255,45,120,0.35)" strokeWidth="1.2" />
      <line x1="80" y1="100" x2="110" y2="100" stroke="rgba(0,255,204,0.3)" strokeWidth="1.2" />
      <line x1="80" y1="128" x2="110" y2="100" stroke="rgba(255,224,74,0.25)" strokeWidth="1.2" />
      <line x1="140" y1="72" x2="110" y2="100" stroke="rgba(255,45,120,0.3)" strokeWidth="1.2" />
      <line x1="140" y1="100" x2="110" y2="100" stroke="rgba(0,255,204,0.35)" strokeWidth="1.2" />
      <line x1="140" y1="128" x2="110" y2="100" stroke="rgba(255,45,120,0.35)" strokeWidth="1.2" />

      {/* Cross connections mid layer */}
      <line x1="80" y1="72" x2="80" y2="128" stroke="rgba(255,45,120,0.1)" strokeWidth="0.8" strokeDasharray="3 3" />
      <line x1="140" y1="72" x2="140" y2="128" stroke="rgba(0,255,204,0.1)" strokeWidth="0.8" strokeDasharray="3 3" />

      {/* Outer nodes */}
      <circle cx="30" cy="40" r="5" fill="rgba(255,45,120,0.3)" stroke="#ff2d78" strokeWidth="1" />
      <circle cx="30" cy="100" r="5" fill="rgba(0,255,204,0.2)" stroke="#00ffcc" strokeWidth="1" />
      <circle cx="30" cy="160" r="5" fill="rgba(255,45,120,0.3)" stroke="#ff2d78" strokeWidth="1" />
      <circle cx="190" cy="40" r="5" fill="rgba(0,255,204,0.2)" stroke="#00ffcc" strokeWidth="1" />
      <circle cx="190" cy="100" r="5" fill="rgba(255,45,120,0.3)" stroke="#ff2d78" strokeWidth="1" />
      <circle cx="190" cy="160" r="5" fill="rgba(0,255,204,0.2)" stroke="#00ffcc" strokeWidth="1" />

      {/* Mid layer nodes */}
      <circle cx="80" cy="72" r="7" fill="rgba(15,15,26,0.9)" stroke="#ff2d78" strokeWidth="1.5" />
      <circle cx="80" cy="100" r="7" fill="rgba(15,15,26,0.9)" stroke="#00ffcc" strokeWidth="1.5" />
      <circle cx="80" cy="128" r="7" fill="rgba(15,15,26,0.9)" stroke="#ffe04a" strokeWidth="1.5" />
      <circle cx="140" cy="72" r="7" fill="rgba(15,15,26,0.9)" stroke="#00ffcc" strokeWidth="1.5" />
      <circle cx="140" cy="100" r="7" fill="rgba(15,15,26,0.9)" stroke="#ff2d78" strokeWidth="1.5" />
      <circle cx="140" cy="128" r="7" fill="rgba(15,15,26,0.9)" stroke="#ff2d78" strokeWidth="1.5" />

      {/* Inner glow dots on mid nodes */}
      <circle cx="80" cy="72" r="3" fill="#ff2d78" opacity="0.7" />
      <circle cx="80" cy="100" r="3" fill="#00ffcc" opacity="0.6" />
      <circle cx="80" cy="128" r="3" fill="#ffe04a" opacity="0.6" />
      <circle cx="140" cy="72" r="3" fill="#00ffcc" opacity="0.7" />
      <circle cx="140" cy="100" r="3" fill="#ff2d78" opacity="0.6" />
      <circle cx="140" cy="128" r="3" fill="#ff2d78" opacity="0.6" />

      {/* Center node - large glowing hub */}
      <circle cx="110" cy="100" r="22" fill="rgba(15,15,26,0.95)" stroke="rgba(255,45,120,0.6)" strokeWidth="1.5" />
      <circle cx="110" cy="100" r="17" fill="rgba(255,45,120,0.08)" stroke="rgba(255,45,120,0.3)" strokeWidth="1" />
      <circle cx="110" cy="100" r="12" fill="rgba(255,45,120,0.12)" />

      {/* Center icon: psychology/brain symbol via paths */}
      <text
        x="110"
        y="106"
        textAnchor="middle"
        fontFamily="Material Symbols Outlined"
        fontSize="18"
        fill="#ff2d78"
        style={{ fontVariationSettings: "'FILL' 1" }}
      >
        memory
      </text>

      {/* Animated pulse rings (using opacity trick) */}
      <circle cx="110" cy="100" r="28" stroke="rgba(255,45,120,0.15)" strokeWidth="1" fill="none">
        <animate attributeName="r" values="22;35;22" dur="3s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.5;0;0.5" dur="3s" repeatCount="indefinite" />
      </circle>
      <circle cx="110" cy="100" r="40" stroke="rgba(0,255,204,0.1)" strokeWidth="1" fill="none">
        <animate attributeName="r" values="30;48;30" dur="4s" repeatCount="indefinite" />
        <animate attributeName="opacity" values="0.4;0;0.4" dur="4s" repeatCount="indefinite" />
      </circle>

      {/* Traveling data packets on connections */}
      <circle r="2.5" fill="#ff2d78" opacity="0.9">
        <animateMotion dur="2.5s" repeatCount="indefinite" path="M80,72 L110,100" />
        <animate attributeName="opacity" values="0;1;0" dur="2.5s" repeatCount="indefinite" />
      </circle>
      <circle r="2" fill="#00ffcc" opacity="0.9">
        <animateMotion dur="3s" repeatCount="indefinite" path="M140,100 L110,100" />
        <animate attributeName="opacity" values="0;1;0" dur="3s" repeatCount="indefinite" />
      </circle>
      <circle r="2" fill="#ffe04a" opacity="0.8">
        <animateMotion dur="2s" repeatCount="indefinite" path="M30,160 L80,128 L110,100" />
        <animate attributeName="opacity" values="0;0.8;0" dur="2s" repeatCount="indefinite" />
      </circle>
      <circle r="2" fill="#ff2d78" opacity="0.8">
        <animateMotion dur="3.5s" repeatCount="indefinite" path="M190,40 L140,72 L110,100" />
        <animate attributeName="opacity" values="0;0.8;0" dur="3.5s" repeatCount="indefinite" />
      </circle>
    </svg>
  );
}
