import { detectSite } from "../shared/site";
import type { SiteName } from "../shared/types";

export interface ConversationSnapshot {
  site: SiteName;
  sourceUrl: string;
  sourceConversationId: string | null;
  promptText: string;
  replyText: string;
  promptHash: string;
  replyHash: string;
  isPartial: boolean;
  captureMethod: string;
}

export interface SiteAdapter {
  site: SiteName;
  matches(): boolean;
  getConversationId(): string | null;
  getLatestSnapshot(): ConversationSnapshot | null;
  getSelectionText(): string;
  insertText(text: string): Promise<void>;
}

function textFromNode(node: Element | null | undefined): string {
  return node?.textContent?.trim() ?? "";
}

function composerElement(): HTMLElement | HTMLTextAreaElement | null {
  return (
    document.querySelector('[contenteditable="true"][role="textbox"]') ||
    document.querySelector("textarea") ||
    null
  ) as HTMLElement | HTMLTextAreaElement | null;
}

export function createAdapter(): SiteAdapter {
  const site = detectSite(window.location.hostname);
  if (site === "claude") {
    return createClaudeAdapter();
  }
  if (site === "chatgpt") {
    return createChatGPTAdapter();
  }
  return createFallbackAdapter();
}

function createChatGPTAdapter(): SiteAdapter {
  return {
    site: "chatgpt",
    matches() {
      return true;
    },
    getConversationId() {
      return window.location.pathname || null;
    },
    getLatestSnapshot() {
      const prompts = Array.from(document.querySelectorAll('[data-message-author-role="user"]'));
      const replies = Array.from(document.querySelectorAll('[data-message-author-role="assistant"]'));
      const prompt = prompts.at(-1);
      const reply = replies.at(-1);
      if (!prompt || !reply) {
        return null;
      }
      const promptText = textFromNode(prompt);
      const replyText = textFromNode(reply);
      if (!promptText || !replyText) {
        return null;
      }
      return {
        site: "chatgpt",
        sourceUrl: window.location.href,
        sourceConversationId: window.location.pathname,
        promptText,
        replyText,
        promptHash: `${promptText.length}:${promptText.slice(0, 128)}`,
        replyHash: `${replyText.length}:${replyText.slice(0, 128)}`,
        isPartial: Boolean(document.querySelector('[data-testid="stop-button"]')),
        captureMethod: "dom_observer",
      };
    },
    getSelectionText() {
      return window.getSelection()?.toString().trim() ?? "";
    },
    async insertText(text: string) {
      const composer = composerElement();
      if (!composer) return;
      if (composer instanceof HTMLTextAreaElement) {
        composer.value = `${composer.value}${text}`;
        composer.dispatchEvent(new Event("input", { bubbles: true }));
        return;
      }
      composer.focus();
      document.execCommand("insertText", false, text);
    },
  };
}

function createClaudeAdapter(): SiteAdapter {
  return {
    site: "claude",
    matches() {
      return true;
    },
    getConversationId() {
      return window.location.pathname || null;
    },
    getLatestSnapshot() {
      const promptNodes = Array.from(
        document.querySelectorAll('[data-testid*="user"], [data-message-author-role="user"], article'),
      );
      const replyNodes = Array.from(
        document.querySelectorAll('[data-testid*="assistant"], [data-message-author-role="assistant"], article'),
      );
      const prompt = promptNodes.at(-1);
      const reply = replyNodes.at(-1);
      if (!prompt || !reply) {
        return null;
      }
      const promptText = textFromNode(prompt);
      const replyText = textFromNode(reply);
      if (!promptText || !replyText) {
        return null;
      }
      return {
        site: "claude",
        sourceUrl: window.location.href,
        sourceConversationId: window.location.pathname,
        promptText,
        replyText,
        promptHash: `${promptText.length}:${promptText.slice(0, 128)}`,
        replyHash: `${replyText.length}:${replyText.slice(0, 128)}`,
        isPartial: Boolean(document.querySelector('button[aria-label*="Stop"], button[data-testid*="stop"]')),
        captureMethod: "dom_observer",
      };
    },
    getSelectionText() {
      return window.getSelection()?.toString().trim() ?? "";
    },
    async insertText(text: string) {
      const composer = composerElement();
      if (!composer) return;
      if (composer instanceof HTMLTextAreaElement) {
        composer.value = `${composer.value}${text}`;
        composer.dispatchEvent(new Event("input", { bubbles: true }));
        return;
      }
      composer.focus();
      document.execCommand("insertText", false, text);
    },
  };
}

function createFallbackAdapter(): SiteAdapter {
  return {
    site: "unknown",
    matches() {
      return true;
    },
    getConversationId() {
      return window.location.pathname || null;
    },
    getLatestSnapshot() {
      return null;
    },
    getSelectionText() {
      return window.getSelection()?.toString().trim() ?? "";
    },
    async insertText(text: string) {
      const composer = composerElement();
      if (!composer) return;
      if (composer instanceof HTMLTextAreaElement) {
        composer.value = `${composer.value}${text}`;
        composer.dispatchEvent(new Event("input", { bubbles: true }));
        return;
      }
      composer.focus();
      document.execCommand("insertText", false, text);
    },
  };
}

