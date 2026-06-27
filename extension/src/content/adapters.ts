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
  function getClaudeConversationId(): string | null {
    // Claude URLs look like: /chat/abc123-...
    const match = window.location.pathname.match(/\/chat\/([^/?#]+)/);
    return match ? match[1] : window.location.pathname || null;
  }

  function isStreaming(): boolean {
    // Confirmed from actual Claude DOM: stop button has aria-label="Stop Response"
    return Boolean(
      document.querySelector('button[aria-label="Stop Response"]') ||
      document.querySelector('[data-testid="stop-button"]'),
    );
  }

  function getAssistantNodes(): Element[] {
    // From actual Claude HTML: assistant content is in `.standard-markdown` divs
    // data-testid="assistant-message" is NOT present in Claude's current DOM
    const byClass = Array.from(document.querySelectorAll(".standard-markdown"));
    if (byClass.length > 0) return byClass;
    // Fallbacks for potential future DOM changes
    const byTestId = Array.from(document.querySelectorAll('[data-testid="assistant-message"]'));
    if (byTestId.length > 0) return byTestId;
    return Array.from(document.querySelectorAll('[data-message-author-role="assistant"]'));
  }

  return {
    site: "claude",
    matches() {
      return true;
    },
    getConversationId() {
      return getClaudeConversationId();
    },
    getLatestSnapshot() {
      // Confirmed from actual Claude DOM: user messages have data-testid="user-message"
      const promptNodes = Array.from(
        document.querySelectorAll('[data-testid="user-message"]'),
      );
      const replyNodes = getAssistantNodes();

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
      // Guard: if prompt and reply have identical text something went wrong
      if (promptText === replyText) {
        return null;
      }
      return {
        site: "claude",
        sourceUrl: window.location.href,
        sourceConversationId: getClaudeConversationId(),
        promptText,
        replyText,
        promptHash: `${promptText.length}:${promptText.slice(0, 128)}`,
        replyHash: `${replyText.length}:${replyText.slice(0, 128)}`,
        isPartial: isStreaming(),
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

