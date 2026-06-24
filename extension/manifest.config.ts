import { defineManifest } from "@crxjs/vite-plugin";

export default defineManifest({
  manifest_version: 3,
  name: "Shared Memory",
  version: "0.1.0",
  description: "Cross-LLM memory capture and retrieval.",
  action: {
    default_popup: "popup.html",
  },
  options_page: "options.html",
  background: {
    service_worker: "src/background/index.ts",
    type: "module",
  },
  permissions: ["storage", "tabs", "scripting", "activeTab", "alarms"],
  host_permissions: ["https://chatgpt.com/*", "https://chat.openai.com/*", "https://claude.ai/*"],
  optional_host_permissions: ["http://*/*", "https://*/*"],
  content_scripts: [
    {
      matches: ["https://chatgpt.com/*", "https://chat.openai.com/*", "https://claude.ai/*"],
      js: ["src/content/index.ts"],
      run_at: "document_idle",
    },
  ],
});
