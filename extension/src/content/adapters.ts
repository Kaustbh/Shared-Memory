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
  getComposerElement(): HTMLElement | HTMLTextAreaElement | null;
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
  if (site === "gemini") {
    return createGeminiAdapter();
  }
  return createFallbackAdapter();
}

function createChatGPTAdapter(): SiteAdapter {
  return {
    site: "chatgpt",
    matches() {
      return true;
    },
    getComposerElement: composerElement,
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

  function getAssistantTurnElements(): Element[] {
    // Strategy 1: data-is-streaming containers (most reliable per-turn wrapper)
    const streamingContainers = Array.from(
      document.querySelectorAll('[data-is-streaming]'),
    );
    if (streamingContainers.length > 0) {
      return streamingContainers;
    }

    // Strategy 2: data-testid="assistant-message"
    const byTestId = Array.from(
      document.querySelectorAll('[data-testid="assistant-message"]'),
    );
    if (byTestId.length > 0) {
      return byTestId;
    }

    // Strategy 3: top-level .standard-markdown (exclude nested ones)
    const allMarkdown = Array.from(document.querySelectorAll(".standard-markdown"));
    const topLevel = allMarkdown.filter(
      (el) => !el.parentElement?.closest(".standard-markdown")
    );
    if (topLevel.length > 0) {
      return topLevel;
    }

    // Final fallback
    return Array.from(document.querySelectorAll('[data-message-author-role="assistant"]'));
  }

  function extractReplyText(container: Element): string {
    // Prefer the rendered markdown content over raw container text
    // (avoids picking up UI chrome like thinking-process labels if possible)
    const markdownEl = container.querySelector(".standard-markdown");
    if (markdownEl) {
      return markdownEl.textContent?.trim() ?? "";
    }
    // For assistant-message or fallback containers, use direct textContent
    return container.textContent?.trim() ?? "";
  }

  return {
    site: "claude",
    matches() {
      return true;
    },
    getComposerElement: composerElement,
    getConversationId() {
      return getClaudeConversationId();
    },
    getLatestSnapshot() {
      // Confirmed from actual Claude DOM: user messages have data-testid="user-message"
      const promptNodes = Array.from(
        document.querySelectorAll('[data-testid="user-message"]'),
      );
      const assistantTurns = getAssistantTurnElements();

      const prompt = promptNodes.at(-1);
      const replyTurn = assistantTurns.at(-1);

      if (!prompt || !replyTurn) {
        return null;
      }
      const promptText = textFromNode(prompt);
      const replyText = extractReplyText(replyTurn);
      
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

function createGeminiAdapter(): SiteAdapter {
  return {
    site: "gemini",
    matches() {
      return true;
    },
    getComposerElement: composerElement,
    getConversationId() {
      const match = window.location.pathname.match(/\/app\/([^/?#]+)/);
      return match ? match[1] : window.location.pathname || null;
    },
    getLatestSnapshot() {
      const promptNodes = Array.from(document.querySelectorAll('.user-query-bubble-with-background .query-text'));
      const replyNodes = Array.from(document.querySelectorAll('message-content'));

      const prompt = promptNodes.at(-1);
      const replyTurn = replyNodes.at(-1);

      if (!prompt || !replyTurn) {
        return null;
      }

      const promptText = textFromNode(prompt);
      const markdownEl = replyTurn.querySelector(".markdown");
      const replyText = markdownEl ? textFromNode(markdownEl) : textFromNode(replyTurn);

      if (!promptText || !replyText) {
        return null;
      }
      if (promptText === replyText) {
        return null;
      }

      const isStreaming = Boolean(
        document.querySelector('button[aria-label*="Stop"]') ||
        document.querySelector('button[aria-label*="stop"]') ||
        document.querySelector('mat-icon[data-mat-icon-name="stop"]')
      );

      return {
        site: "gemini",
        sourceUrl: window.location.href,
        sourceConversationId: this.getConversationId(),
        promptText,
        replyText,
        promptHash: `${promptText.length}:${promptText.slice(0, 128)}`,
        replyHash: `${replyText.length}:${replyText.slice(0, 128)}`,
        isPartial: isStreaming,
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
    getComposerElement: composerElement,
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

