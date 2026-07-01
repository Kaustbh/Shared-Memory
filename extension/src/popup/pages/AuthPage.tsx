import React, { useState } from "react";
import { browser } from "../../shared/browser";
import { useAppStore } from "../../store/useAppStore";
import type { Thread } from "../../shared/types";

async function sendMessage<T>(message: unknown): Promise<T> {
  const response = await browser.runtime.sendMessage(message);
  if (!response?.ok) {
    throw new Error(response?.error ?? "Unknown extension error");
  }
  return response as T;
}

export function AuthPage() {
  const { loading, refreshState } = useAppStore();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const { error } = useAppStore();

  async function handleAuth() {
    setLocalError(null);
    setLocalSuccess(null);
    useAppStore.setState({ loading: true });
    try {
      const message =
        mode === "login"
          ? { type: "auth/login", email, password }
          : { type: "auth/register", email, password };
      const response = await sendMessage<{ ok: true }>(message);
      if (response.ok) {
        setLocalSuccess(mode === "login" ? "Logged in." : "Account created.");
        await refreshState();
        const listResponse = await browser.runtime.sendMessage({ type: "threads/list" });
        if (listResponse?.ok && listResponse.threads) {
          useAppStore.setState({ threads: listResponse.threads as Thread[] });
        }
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Auth failed");
      useAppStore.setState({ loading: false });
    }
  }

  return (
    <main className="w-full min-h-[500px] bg-background text-on-background flex flex-col justify-start items-center pt-8 pb-4 px-margin-mobile relative z-0">
      <div className="auth-canvas"></div>
      <div className="w-full max-w-[420px] z-10 py-sm">
        <header className="flex flex-col items-center mb-md space-y-xs">
          <div className="flex items-center gap-xs">
            <span className="material-symbols-outlined text-primary text-[28px]" style={{ fontVariationSettings: "'FILL' 1" }}>memory</span>
            <h1 className="font-headline text-3xl text-on-surface font-bold tracking-tight">SharedMemory</h1>
          </div>
          <p className="font-body text-sm text-on-surface-variant text-center opacity-80">Capture. Remember. Reuse.</p>
        </header>

        <div className="glass-card rounded-xl p-md flex flex-col space-y-sm">
          <section className="space-y-sm">
            <h2 className="font-headline text-xl text-on-surface font-semibold">{mode === "login" ? "Login" : "Register"}</h2>
            <div className="h-[2px] w-8 bg-primary rounded-full"></div>
          </section>

          {localError || error ? <div className="text-error text-sm">{localError ?? error}</div> : null}
          {localSuccess ? <div className="text-primary text-sm">{localSuccess}</div> : null}

          <form className="flex flex-col gap-sm" onSubmit={(e) => { e.preventDefault(); void handleAuth(); }}>
            <div className="flex flex-col gap-xs">
              <label className="font-label text-[10px] text-on-surface-variant font-medium ml-unit uppercase tracking-wider" htmlFor="email">Email</label>
              <div className="input-focus-ring flex items-center bg-surface-container-low/50 border border-outline-variant rounded-lg px-md h-10 transition-all">
                <span className="material-symbols-outlined text-outline text-[18px] mr-sm">alternate_email</span>
                <input
                  className="bg-transparent border-none focus:ring-0 w-full font-body text-sm text-on-surface placeholder:text-outline/50"
                  id="email"
                  placeholder="dev@sharedmemory.io"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>
            <div className="flex flex-col gap-xs">
              <div className="flex justify-between items-end px-unit">
                <label className="font-label text-[10px] text-on-surface-variant font-medium uppercase tracking-wider" htmlFor="password">Password</label>
              </div>
              <div className="input-focus-ring flex items-center bg-surface-container-low/50 border border-outline-variant rounded-lg px-md h-10 transition-all">
                <span className="material-symbols-outlined text-outline text-[18px] mr-sm">lock</span>
                <input
                  className="bg-transparent border-none focus:ring-0 w-full font-body text-sm text-on-surface placeholder:text-outline/50"
                  id="password"
                  placeholder="••••••••••••"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button className="text-outline hover:text-primary transition-colors" type="button">
                  <span className="material-symbols-outlined text-[18px]">visibility</span>
                </button>
              </div>
            </div>
            <div className="flex flex-col gap-sm">
              <div className="flex items-center gap-sm px-unit">
                <input className="w-4 h-4 rounded border-outline-variant bg-surface-container-low text-primary focus:ring-primary/40 focus:ring-offset-background" id="remember" type="checkbox" />
                <label className="font-label text-[10px] text-on-surface-variant" htmlFor="remember">Keep me signed in</label>
              </div>
              <button
                className="group relative h-12 w-full bg-primary text-on-primary font-headline text-lg font-bold rounded-lg flex justify-center items-center gap-sm active:scale-95 transition-all duration-200 overflow-hidden shadow-[0_0_20px_rgba(255,45,120,0.3)] hover:shadow-[0_0_30px_rgba(255,45,120,0.5)] disabled:opacity-50"
                type="submit"
                disabled={loading}
              >
                <span className="relative z-10">{mode === "login" ? "Sign In" : "Create Account"}</span>
                <span className="material-symbols-outlined relative z-10 transition-transform group-hover:translate-x-1">login</span>
                <div className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity"></div>
              </button>
              {mode === "login" && (
                <a className="text-center font-label text-[10px] text-primary hover:text-primary-fixed-dim transition-colors font-medium" href="#">Forgot password?</a>
              )}
            </div>
          </form>
          <div className="flex items-center gap-md py-sm">
            <div className="flex-1 h-[1px] bg-outline-variant/30"></div>
            <span className="font-label text-[10px] text-outline uppercase tracking-[0.2em] font-bold">or</span>
            <div className="flex-1 h-[1px] bg-outline-variant/30"></div>
          </div>
          <div className="grid grid-cols-2 gap-sm">
            <button className="flex items-center justify-center gap-sm h-10 border border-outline-variant/50 rounded-lg font-label text-xs text-on-surface-variant hover:bg-surface-container-highest/50 hover:text-on-surface hover:border-outline transition-all active:scale-95">
              <img className="w-4 h-4" src="https://lh3.googleusercontent.com/aida-public/AB6AXuCl7chlqG8d-jmJKQauIZSeiK4DcTfjldGaP47I1uSGnJB3llFKU7YhQb-WDsfS8WV5faO2wQzYiKiIq_eapH8I2OZ9lpEPEz5_1Ax8pDsSF-w1Y_8RyyDOOU2gfht3_hQRTgYw5g9Y3n1RLkzNh9-oVT4w253j3yV9bSQYWfdKYmLZ1YVaxme2pwjaDg9pWe7zrq2txB4JOE9VNw4Aij1aKwxEQ7jo50NtZN_Yx4s03P2VQFwptKXKuZIgy6BBiRZn8H-roCtGTk4-" />
              Google
            </button>
            <button className="flex items-center justify-center gap-sm h-10 border border-outline-variant/50 rounded-lg font-label text-xs text-on-surface-variant hover:bg-surface-container-highest/50 hover:text-on-surface hover:border-outline transition-all active:scale-95">
              <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"></path></svg>
              GitHub
            </button>
          </div>
        </div>
        <footer className="mt-md text-center">
          <div className="flex items-center gap-md py-sm mb-md">
            <div className="flex-1 h-[1px] bg-outline-variant/20"></div>
          </div>
          <p className="font-body text-sm text-on-surface-variant">
            {mode === "login" ? "New here? " : "Already have an account? "}
            <a
              className="text-primary font-bold hover:text-primary-fixed-dim underline-offset-4 transition-all cursor-pointer"
              onClick={() => setMode(mode === "login" ? "register" : "login")}
            >
              {mode === "login" ? "Create account →" : "Sign in →"}
            </a>
          </p>
        </footer>
        <div className="mt-md text-center opacity-30"><span className="font-label text-[10px] text-outline uppercase tracking-widest">v0.1.0</span></div>
      </div>
    </main>
  );
}
