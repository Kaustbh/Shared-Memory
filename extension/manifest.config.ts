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
  version: "1.0.0",
  description: "Cross-LLM memory capture and retrieval across ChatGPT, Claude, and Gemini.",
  key: "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQDMWqNVnDdvVYYc2WPB7LdbqeM2gIB0ba8pyj8vQFjiR8cBZSxNHPwYFYQ/7PENT01qE60Fe8a9bfdrkkOv0VXj8AxHYg3eSbGdj6ocsTqHJuwyeEWvA99hAJEli/VQyYqgaSFQChlVjyqhxOFf1g2BeV+e6Np5WTBFOzBJQTWzn+Kc7j53zwpgYvCAAazKmBCwFYDYZINdVTfIHX/2LNXHzNxJaRMwUTleQ5X8tk5wd0fVhG6oq4vXZPsuk7QbirL+vVt2HAEye7fnqirUZotSwezmNCExIblNu8nkBuhSF46peW7XE3EzTYOrs2XdZ8K00HAsLrmUO3v0W0+ZY26PAgMBAAECggEAVMWCvShVHLPDMyOBDPi4JWfHsBvFbcb0Y2cZJ+5PEOtKpAsGwiR0dT8zwdr2MhnEGO15mG08x+cevLqLpps1wJ0bUt9btmsmqaBnpohkqZ0dXWBkM9Js703vaD5zcORyQ9Hotk3CLap6umm0Pm/K4Xtqjb61pqI3cni3sqPA9bZuxBpe7Fu90h/6Y81XhNXN4/BBVbgkNFsLgis4czT/UQFEKI4HodWjZS6SVYpwo9/HR1Aov6nQMRgMTfyx1d0mnjuez1X5ygz843XZI9b2DoNz6vcdDbqJ1UK+egmDE77r4vXzM+Dxnmo7b4xdDEUNGYPwcr97mf4Jg4IWMqDZ1QKBgQD4HVbNHoCGQnh7wXqoX+x/Tt2Mw78w9p6GpIMyBAjhLJg5FlXLm6M1dfgONqvnn0y5Th3d3lSvfQ2RkB55IAetoiIC3LZeVkL/2tH0oX7qRqEkb37RiwrKdHkcL21HQ6IwfKBRBwvdof//PP9J2pQAQHF7nzlTs6Tt2hb3YypExQKBgQDS2UNVu6VOQsOml5yeyIyNf3Z53DfPNiCOurmahWGOv6aygL66R2uHQRjZ12ztx6gJ7P7EgdPSrapOcpAukjBmupNvlcwYYvVxmzWgZUqMvIHcy2ioDA37arOKrt7NG94T0cOyfYkXFDKJMcuTA8XJbUQOvGiecSvnih1OigKjQwKBgQCwMM1yDcYBEXTTlRqQNMYRxaRokJzVnVwHiw2rV9giZvOWHnlAhD5K+YH0PfinG6V1NbbZ1kdW8zvOcYRiSU+KiscSNz++EA21+OL9kC07GnrWD+MD1HQOPtW+ISO95pZnTijeQV24vpC25M742CIfZ6PuwKwJ91kYmrWSabYbbQKBgC0lym5EJMxSLXSxiB7T0IzH20WSqvyamXQWdYGpx876KKaWPMDEZDjs7nZO04tCsi+V6KOJLSMyfoIXs9nVAbotfz5oc/BQ2D+APYZfygvCnYf6oilBk4jfOxyZ/ykqK25Q/zdr+/vOHlgUKoQLTcGovObu3vP2RbFpeIcFtDTjAoGAVqDG0ab5sg60qEsk583HqNhsvNDvuG7vQD/mtoUKz5jXHWXtSIydUcGjQpr9Xxw718vxueVhVzTsNY47c66IwkZ8vaUFDC+cM71KC5JlKF5utGXP3w1giZo+efizmc0zepZEr93t45+ofkxu9ojcmAN82U6e5P2Zddv5ISLdBTs=",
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
  permissions: ["storage", "tabs", "scripting", "activeTab", "alarms", "identity", "contextMenus", "clipboardWrite"],
  host_permissions: ["https://chatgpt.com/*", "https://chat.openai.com/*", "https://claude.ai/*", "https://gemini.google.com/*"],
  content_scripts: [
    {
      matches: ["https://chatgpt.com/*", "https://chat.openai.com/*", "https://claude.ai/*", "https://gemini.google.com/*"],
      js: ["src/content/index.ts"],
      run_at: "document_idle",
    },
  ],
});
