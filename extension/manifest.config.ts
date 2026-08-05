import { defineManifest } from "@crxjs/vite-plugin";

function toExternalMatch(rawOrigin: string): string {
  const trimmed = rawOrigin.trim();
  if (!trimmed) {
    return "";
  }

  const normalized = trimmed.startsWith("http://") || trimmed.startsWith("https://") ? trimmed : `https://${trimmed}`;
  const parsed = new URL(normalized);
  return `${parsed.origin}/*`;
}

function getExternalCallbackMatches(): string[] {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const configuredOrigins = (env?.VITE_AUTH_CALLBACK_ORIGIN ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const defaults = [
    "https://email-verification-vercel.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://localhost:3000",
  ];

  return Array.from(new Set([...defaults, ...configuredOrigins].map((origin) => toExternalMatch(origin)).filter(Boolean)));
}

const externallyConnectable = getExternalCallbackMatches().length
  ? {
      matches: getExternalCallbackMatches(),
    }
  : undefined;

export default defineManifest({
  manifest_version: 3,
  name: "Shared Memory — AI Chat Memory",
  version: "0.1.0",
  description: "Cross-LLM memory capture and retrieval across ChatGPT, Claude, and Gemini.",
  icons: {
    "16": "icons/icon16.png",
    "32": "icons/icon32.png",
    "48": "icons/icon48.png",
    "128": "icons/icon128.png",
  },
  action: {
    default_popup: "popup.html",
    default_icon: {
      "16": "icons/icon16.png",
      "32": "icons/icon32.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png",
    },
  },
  background: {
    service_worker: "src/background/index.ts",
    type: "module",
  },
  externally_connectable: externallyConnectable,
  permissions: ["storage", "tabs", "scripting", "activeTab", "alarms", "identity"],
  host_permissions: ["https://chatgpt.com/*", "https://chat.openai.com/*", "https://claude.ai/*", "https://gemini.google.com/*"],
  content_scripts: [
    {
      matches: ["https://chatgpt.com/*", "https://chat.openai.com/*", "https://claude.ai/*", "https://gemini.google.com/*"],
      js: ["src/content/index.ts"],
      run_at: "document_idle",
    },
  ],
});
