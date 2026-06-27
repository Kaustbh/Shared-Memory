import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { browser } from "../shared/browser";
import "../styles/app.css";

function OptionsPage() {
  const [apiBaseUrl, setApiBaseUrl] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void browser.runtime.sendMessage({ type: "state/get" }).then((response) => {
      if (response?.ok && response.state) {
        setApiBaseUrl(response.state.apiBaseUrl ?? "");
      }
    });
  }, []);

  async function save() {
    setStatus(null);
    setError(null);
    try {
      let normalizedOrigin = "";
      try {
        let value = apiBaseUrl.trim();
        if (!value) throw new Error("API base URL is not configured");
        if (!/^https?:\/\//i.test(value)) {
          value = value.startsWith("localhost") || value.startsWith("127.0.0.1") ? `http://${value}` : `https://${value}`;
        }
        normalizedOrigin = new URL(value).origin;
      } catch (err) {
        throw new Error("Invalid API base URL format");
      }
      const granted = await browser.permissions.request({ origins: [`${normalizedOrigin}/*`] });
      if (!granted) {
        throw new Error("Permission request failed or was denied");
      }
      const response = await browser.runtime.sendMessage({ type: "settings/save", apiBaseUrl });
      if (!response?.ok) {
        throw new Error(response?.error ?? "Unable to save settings");
      }
      if (response.state?.apiBaseUrl) {
        setApiBaseUrl(response.state.apiBaseUrl);
      }
      setStatus("Settings saved.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to save settings");
    }
  }

  return (
    <div className="shell">
      <div className="panel">
        <header className="hero">
          <div className="eyebrow">Shared Memory</div>
          <h1 className="title">Backend settings</h1>
          <p className="subtitle">Point the extension at the separately deployed FastAPI backend.</p>
        </header>

        <div className="content">
          <section className="card stack">
            <label className="label">Backend API base URL</label>
            <input
              className="input"
              value={apiBaseUrl}
              onChange={(event) => setApiBaseUrl(event.target.value)}
              placeholder="https://api.example.com"
            />
            <div className="meta">
              The extension will request host permission for this origin before saving.
            </div>
            <button className="button" onClick={() => void save()} disabled={!apiBaseUrl.trim()}>
              Save
            </button>
          </section>
          {status ? <div className="success">{status}</div> : null}
          {error ? <div className="error">{error}</div> : null}
        </div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <OptionsPage />
  </React.StrictMode>,
);
