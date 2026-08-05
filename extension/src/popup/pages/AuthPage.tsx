import React, { useState } from "react";
import { browser } from "../../shared/browser";
import { useAppStore } from "../../store/useAppStore";
import type { Thread, User } from "../../shared/types";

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
  const [showPassword, setShowPassword] = useState(false);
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
      const response = await sendMessage<{ ok: true; state?: { authenticated?: boolean }; text?: string }>(message);
      if (response.ok) {
        if (response.result && typeof response.result === "object") {
          const result = response.result as { user?: unknown; session?: unknown };
          if (result.user) {
            useAppStore.setState({ authenticated: true, user: result.user as User });
          }
        }
        setLocalSuccess(response.text ?? (mode === "login" ? "Logged in." : "Account created."));
        await refreshState();
        if (response.state?.authenticated) {
          const listResponse = await browser.runtime.sendMessage({ type: "threads/list" });
          if (listResponse?.ok && listResponse.threads) {
            useAppStore.setState({ threads: listResponse.threads as Thread[] });
          }
        }
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Auth failed");
      useAppStore.setState({ loading: false });
    }
  }

  async function handleGoogleAuth() {
    setLocalError(null);
    setLocalSuccess(null);
    useAppStore.setState({ loading: true });
    try {
      const response = await sendMessage<{ ok: true; state?: { authenticated?: boolean }; text?: string }>({ type: "auth/google" });
      if (response.ok) {
        if (response.result && typeof response.result === "object") {
          const result = response.result as { user?: unknown; session?: unknown };
          if (result.user) {
            useAppStore.setState({ authenticated: true, user: result.user as User });
          }
        }
        setLocalSuccess(response.text ?? "Logged in with Google.");
        await refreshState();
        if (response.state?.authenticated) {
          const listResponse = await browser.runtime.sendMessage({ type: "threads/list" });
          if (listResponse?.ok && listResponse.threads) {
            useAppStore.setState({ threads: listResponse.threads as Thread[] });
          }
        }
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "Google sign-in failed");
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
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  className="text-outline hover:text-primary transition-colors"
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  <span className="material-symbols-outlined text-[18px]">{showPassword ? "visibility" : "visibility_off"}</span>
                </button>
              </div>
            </div>
            <div className="flex flex-col gap-sm">
              <div className="flex items-center gap-sm px-unit">
                {/* <input className="w-4 h-4 rounded border-outline-variant bg-surface-container-low text-primary focus:ring-primary/40 focus:ring-offset-background" id="remember" type="checkbox" />
                <label className="font-label text-[10px] text-on-surface-variant" htmlFor="remember">Keep me signed in</label> */}
              </div>
              <button
                className="group relative h-12 w-full bg-primary text-on-primary font-headline text-lg font-bold rounded-lg flex justify-center items-center gap-sm active:scale-95 transition-all duration-200 overflow-hidden shadow-[0_0_20px_rgba(255,45,120,0.3)] hover:shadow-[0_0_30px_rgba(255,45,120,0.5)] disabled:opacity-50"
                type="submit"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <span className="animate-spin inline-block h-4 w-4 rounded-full border-2 border-current border-t-transparent" />
                    <span className="relative z-10">{mode === "login" ? "Signing in..." : "Creating account..."}</span>
                  </>
                ) : (
                  <>
                    <span className="relative z-10">{mode === "login" ? "Sign In" : "Create Account"}</span>
                    <span className="material-symbols-outlined relative z-10 transition-transform group-hover:translate-x-1">login</span>
                  </>
                )}
                <div className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity"></div>
              </button>
              {mode === "login" && (
                <a className="text-center font-label text-[10px] text-primary hover:text-primary-fixed-dim transition-colors font-medium" href="#"></a>
              )}
            </div>
          </form>
          <div className="flex items-center gap-md py-sm">
            <div className="flex-1 h-[1px] bg-outline-variant/30"></div>
            <span className="font-label text-[10px] text-outline uppercase tracking-[0.2em] font-bold">or</span>
            <div className="flex-1 h-[1px] bg-outline-variant/30"></div>
          </div>
          <div className="flex flex-col gap-sm">
            <button
              className="flex items-center justify-center gap-sm h-10 border border-outline-variant/50 rounded-lg font-label text-xs text-on-surface-variant hover:bg-surface-container-highest/50 hover:text-on-surface hover:border-outline transition-all active:scale-95 disabled:opacity-50"
              type="button"
              onClick={() => void handleGoogleAuth()}
              disabled={loading}
            >
              {loading ? (
                <>
                  <span className="animate-spin inline-block h-4 w-4 rounded-full border-2 border-current border-t-transparent" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M12 10.2v3.9h5.5c-.2 1.3-.9 2.4-2 3.2v2.7h3.2c1.8-1.6 2.9-4 2.9-6.8 0-.7-.1-1.3-.2-1.9H12z" />
                    <path fill="#34A853" d="M6.4 14.1 5.8 16.4l-2.2.1A9.9 9.9 0 0 1 2 12c0-1.5.3-2.9.9-4.1l2 .4.9 2.1c-.2.5-.3 1-.3 1.6 0 .7.1 1.4.3 2z" />
                    <path fill="#FBBC05" d="M12 6.1c1.3 0 2.4.5 3.2 1.3l2.4-2.4A9.9 9.9 0 0 0 12 2C8.4 2 5.3 4 3.7 7l2.7 2c.8-2.3 3-4 5.6-4z" />
                    <path fill="#EA4335" d="M12 22c2.7 0 5-0.9 6.7-2.4l-3.2-2.7c-.9.6-2 .9-3.5.9-2.6 0-4.8-1.7-5.6-4l-2.7 2A10 10 0 0 0 12 22z" />
                  </svg>
                  Google
                </>
              )}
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
