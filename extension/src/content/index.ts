import { browser } from "../shared/browser";
import { sha256Hex } from "../shared/hash";
import type { ConversationSnapshot, SiteAdapter } from "./adapters";
import { createAdapter } from "./adapters";

const adapter: SiteAdapter = createAdapter();
let lastSnapshotKey = "";
let lastSelectionKey = "";
let scanTimer: number | undefined;
let userJustSentPrompt = false;
let isCapturingEnabled = false;
let lastConvIdForToggle: string | null = null;
let contextInvalidated = false;

/**
 * Returns true if the extension context is still valid.
 * After an extension reload/update, `browser.runtime.id` becomes undefined
 * in the orphaned content script. We use this to gate ALL runtime calls.
 */
function isContextValid(): boolean {
  try {
    return !!browser.runtime?.id;
  } catch {
    return false;
  }
}

/**
 * Safely send a message to the service worker.
 * Returns null instead of throwing if the context is invalidated.
 */
async function safeSendMessage(message: object): Promise<any> {
  if (!isContextValid()) {
    contextInvalidated = true;
    return null;
  }
  try {
    return await browser.runtime.sendMessage(message);
  } catch (err: any) {
    // "Extension context invalidated" or "Could not establish connection"
    if (
      err?.message?.includes("Extension context invalidated") ||
      err?.message?.includes("Could not establish connection") ||
      err?.message?.includes("Receiving end does not exist")
    ) {
      contextInvalidated = true;
      return null;
    }
    throw err;
  }
}

window.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    const target = e.target as Element;
    if (target.tagName === "TEXTAREA" || target.hasAttribute("contenteditable")) {
      userJustSentPrompt = true;
    }
  }
}, { capture: true });

window.addEventListener("mousedown", (e) => {
  const target = e.target as Element;
  const isSendAction =
    target.closest('[data-testid="send-button"]') ||
    target.closest('[aria-label*="Send"]') ||
    target.closest('[aria-label*="send"]') ||
    target.closest('[aria-label*="Regenerate"]') ||
    target.closest('[aria-label*="regenerate"]');

  if (isSendAction) {
    userJustSentPrompt = true;
  }
}, { capture: true });

async function captureSnapshot(snapshot: ConversationSnapshot): Promise<void> {
  const activeThreadId = await getActiveThreadId();
  if (!activeThreadId) {
    return;
  }
  const promptHash = await sha256Hex(snapshot.promptText);
  const replyHash = await sha256Hex(snapshot.replyText);
  const key = `${activeThreadId}:${snapshot.site}:${snapshot.sourceConversationId}:${promptHash}:${replyHash}`;
  if (key === lastSnapshotKey || snapshot.isPartial) {
    return;
  }
  lastSnapshotKey = key;
  try {
    const response = await safeSendMessage({
      type: "capture/turn",
      payload: {
        thread_id: activeThreadId,
        source_site: snapshot.site,
        source_url: snapshot.sourceUrl,
        prompt_text: snapshot.promptText,
        reply_text: snapshot.replyText,
        prompt_hash: promptHash,
        reply_hash: replyHash,
        capture_method: snapshot.captureMethod,
        is_partial: snapshot.isPartial,
        captured_at: new Date().toISOString(),
        response_completed_at: new Date().toISOString(),
      },
    });
    if (response && response.ok === false) {
      throw new Error(response.error ?? "Capture failed");
    }
    // Successfully captured the final generated response, disarm the guard
    userJustSentPrompt = false;
  } catch {
    lastSnapshotKey = "";
  }
}

async function getActiveThreadId(): Promise<string | null> {
  const response = await safeSendMessage({ type: "state/get" });
  if (response?.ok && response.state) {
    return response.state.activeThreadId ?? null;
  }
  return null;
}

function scan(): void {
  // Stop processing entirely if the extension was reloaded
  if (contextInvalidated) return;

  const snapshot = adapter.getLatestSnapshot();
  if (!snapshot) {
    return;
  }

  // Reset capturing to false if we navigate to a new chat (SPA routing)
  if (snapshot.sourceConversationId !== lastConvIdForToggle) {
    isCapturingEnabled = false;
    lastConvIdForToggle = snapshot.sourceConversationId;
  }

  if (!isCapturingEnabled) return;

  // Guard: Only process DOM updates if the user explicitly triggered a new prompt.
  // This completely ignores the massive DOM floods when switching tabs or loading history.
  if (!userJustSentPrompt) return;
  window.clearTimeout(scanTimer);
  scanTimer = window.setTimeout(() => {
    void captureSnapshot(snapshot);
  }, 1500);
}

function observePage(): void {
  const observer = new MutationObserver(() => scan());
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  window.addEventListener("focus", () => scan());
  window.addEventListener("selectionchange", () => {
    const selection = adapter.getSelectionText();
    if (!selection) {
      return;
    }
    const selectionKey = `${selection.slice(0, 256)}:${selection.length}`;
    if (selectionKey === lastSelectionKey) {
      return;
    }
    lastSelectionKey = selectionKey;
  });
  scan();
}

browser.runtime.onMessage.addListener(async (message: { type: string; text?: string }) => {
  // If context is invalidated, return a graceful error instead of crashing
  if (contextInvalidated) {
    return { ok: false, error: "Content script context invalidated. Please refresh the page." };
  }

  if (message.type === "selection/current") {
    return { ok: true, text: adapter.getSelectionText() };
  }
  if (message.type === "insertion/insert" && typeof message.text === "string") {
    await adapter.insertText(message.text);
    return { ok: true };
  }
  if (message.type === "capture/status") {
    return { ok: true, enabled: isCapturingEnabled };
  }
  if (message.type === "capture/toggle") {
    isCapturingEnabled = !isCapturingEnabled;
    return { ok: true, enabled: isCapturingEnabled };
  }
  if (message.type === "capture/disable") {
    isCapturingEnabled = false;
    return { ok: true, enabled: isCapturingEnabled };
  }
  return { ok: false, error: "Unsupported content-script message" };
});

observePage();
