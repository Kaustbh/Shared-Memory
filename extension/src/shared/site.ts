import type { SiteName } from "./types";

export function detectSite(hostname: string): SiteName {
  if (hostname.includes("chatgpt.com") || hostname.includes("chat.openai.com")) {
    return "chatgpt";
  }
  if (hostname.includes("claude.ai")) {
    return "claude";
  }
  if (hostname.includes("gemini.google.com")) {
    return "gemini";
  }
  return "unknown";
}

