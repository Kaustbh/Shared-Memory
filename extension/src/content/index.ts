import { browser } from "../shared/browser";
import { sha256Hex } from "../shared/hash";
import type { ConversationSnapshot, SiteAdapter } from "./adapters";
import { createAdapter } from "./adapters";

const adapter: SiteAdapter = createAdapter();
let lastSnapshotKey = "";
let lastSelectionKey = "";
let scanTimer: number | undefined;
let userJustSentPrompt = false;
const CAPTURE_STATE_KEY = "shared-memory-auto-capture-enabled";
let isCapturingEnabled = readStoredCaptureState();
let contextInvalidated = false;

const notificationHostId = "shared-memory-capture-notification";
let notificationHost: HTMLDivElement | null = null;
let notificationRoot: ShadowRoot | null = null;
let notificationInput: HTMLElement | HTMLTextAreaElement | null = null;
let notificationInputWrapper: HTMLElement | null = null;
let notificationHideTimer: number | undefined;
let notificationInteractionPending = false;

function readStoredCaptureState(): boolean {
  return sessionStorage.getItem(CAPTURE_STATE_KEY) === "true";
}

function persistCaptureState(): void {
  if (isCapturingEnabled) {
    sessionStorage.setItem(CAPTURE_STATE_KEY, "true");
  } else {
    sessionStorage.removeItem(CAPTURE_STATE_KEY);
  }
}

function syncCaptureStateFromStorage(): boolean {
  isCapturingEnabled = readStoredCaptureState();
  return isCapturingEnabled;
}

function removeCaptureNotification(): void {
  window.clearTimeout(notificationHideTimer);
  const host = notificationHost;
  notificationHost = null;
  notificationRoot = null;
  notificationInput = null;
  notificationInputWrapper = null;
  notificationInteractionPending = false;

  if (host?.parentNode) {
    try {
      host.parentNode.removeChild(host);
    } catch {
      // The page may have detached the host during a focus transition.
    }
  }
}

function positionCaptureNotification(): void {
  if (!notificationHost || !notificationRoot || !notificationInput?.isConnected) {
    return;
  }
  const rect = notificationInput.getBoundingClientRect();
  const pill = notificationRoot.querySelector(".pill");
  const pillRect = pill?.getBoundingClientRect();
  if (!pillRect) {
    return;
  }

  const edge = 12;
  const gap = 14;
  const preferredTop = rect.top - pillRect.height - gap;
  const top = Math.max(preferredTop, edge);
  const preferredLeft = rect.left + (rect.width - pillRect.width) / 2;
  const left = Math.min(
    Math.max(preferredLeft, edge),
    window.innerWidth - pillRect.width - edge,
  );
  notificationHost.style.top = `${top + window.scrollY}px`;
  notificationHost.style.left = `${left + window.scrollX}px`;
}

function renderCaptureNotification(input: HTMLElement | HTMLTextAreaElement): void {
  notificationInput = input;
  notificationInputWrapper = input.parentElement;
  if (!notificationHost) {
    notificationHost = document.createElement("div");
    notificationHost.id = notificationHostId;
    notificationHost.style.position = "absolute";
    notificationHost.style.zIndex = "2147483647";
    notificationHost.style.display = "block";
    notificationHost.style.visibility = "visible";
    notificationHost.style.width = "max-content";
    notificationHost.style.height = "auto";
    notificationHost.style.pointerEvents = "auto";
    document.body.appendChild(notificationHost);

    const shadowRoot = notificationHost.attachShadow({ mode: "closed" });
    notificationRoot = shadowRoot;
    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; }
      .pill {
        align-items: center;
        border: 1px solid color-mix(in srgb, var(--accent, #7ee7c5) 32%, transparent);
        border-radius: 999px;
        box-shadow: 0 8px 24px rgba(7, 17, 31, 0.24);
        cursor: default;
        display: inline-flex;
        font: 600 12px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        gap: 6px;
        max-width: min(360px, calc(100vw - 24px));
        padding: 7px 11px;
        transition: opacity 180ms ease, transform 180ms ease;
        white-space: nowrap;
      }
      .active { background: rgba(126, 231, 197, 0.16); color: #7ee7c5; }
      .inactive { background: rgba(242, 198, 109, 0.16); border-color: rgba(242, 198, 109, 0.42); color: #f2c66d; cursor: pointer; pointer-events: auto; }
      .visible { opacity: 1; transform: translateY(0); }
      .hidden { opacity: 0; transform: translateY(4px); }
    `;
    shadowRoot.appendChild(style);
    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "pill";
    shadowRoot.appendChild(pill);
    const toggleFromPill = (): void => {
      isCapturingEnabled = !readStoredCaptureState();
      persistCaptureState();
      showCaptureNotification(input);
    };
    pill.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      notificationInteractionPending = true;
      toggleFromPill();
    });
  }

  showCaptureNotification(input);
}

function showCaptureNotification(input: HTMLElement | HTMLTextAreaElement): void {
  if (!notificationRoot) {
    return;
  }
  syncCaptureStateFromStorage();
  const pill = notificationRoot.querySelector(".pill") as HTMLButtonElement | null;
  if (!pill) {
    return;
  }
  window.clearTimeout(notificationHideTimer);
  pill.className = `pill ${isCapturingEnabled ? "active" : "inactive"} visible`;
  pill.textContent = isCapturingEnabled ? "🟢 Auto-Capture Active" : "⚠️ Auto-Capture is Off. Click to turn ON";
  positionCaptureNotification();
  if (isCapturingEnabled) {
    notificationHideTimer = window.setTimeout(removeCaptureNotification, 1500);
  }
}

function handleComposerFocus(event: Event): void {
  const target = event.target;
  const activeElement = document.activeElement;
  const input = target instanceof HTMLTextAreaElement
    ? target
    : target instanceof HTMLElement && target.isContentEditable
      ? target
      : activeElement instanceof HTMLTextAreaElement
        ? activeElement
        : activeElement instanceof HTMLElement && activeElement.isContentEditable
          ? activeElement
          : adapter.getComposerElement();
  if (!input) {
    return;
  }
  renderCaptureNotification(input);
  void safeSendMessage({ type: "capture/status" }).then((response) => {
    const activeElement = document.activeElement;
    const inputIsActive = input.isConnected && (
      activeElement === input || input.contains(activeElement)
    );
    if (!inputIsActive) {
      removeCaptureNotification();
      return;
    }
    if (response?.ok) {
      syncCaptureStateFromStorage();
      renderCaptureNotification(input);
    }
  });
}

function handleComposerBlur(event: FocusEvent): void {
  if (notificationInteractionPending) {
    return;
  }
  const relatedTarget = event.relatedTarget as Node | null;
  if (!notificationHost?.contains(relatedTarget) && !notificationRoot?.contains(relatedTarget)) {
    removeCaptureNotification();
  }
}

function handleGlobalMouseDown(event: MouseEvent): void {
  if (!notificationHost) {
    return;
  }
  const target = event.target;
  const insideInputWrapper = target instanceof Node && notificationInputWrapper?.contains(target);
  const insideNotification = target instanceof Node && notificationHost.contains(target);
  if (insideNotification) {
    notificationInteractionPending = true;
    window.setTimeout(() => {
      notificationInteractionPending = false;
    }, 0);
    return;
  }
  if (!insideInputWrapper && !insideNotification) {
    removeCaptureNotification();
  }
}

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
  window.addEventListener("focus", handleComposerFocus, { capture: true });
  window.addEventListener("input", handleComposerFocus, { capture: true });
  window.addEventListener("blur", handleComposerBlur, { capture: true });
  document.addEventListener("mousedown", handleGlobalMouseDown, { capture: true });
  window.addEventListener("resize", positionCaptureNotification);
  window.addEventListener("scroll", positionCaptureNotification, { capture: true });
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
    return { ok: true, enabled: syncCaptureStateFromStorage() };
  }
  if (message.type === "capture/toggle") {
    isCapturingEnabled = !readStoredCaptureState();
    persistCaptureState();
    return { ok: true, enabled: isCapturingEnabled };
  }
  if (message.type === "capture/disable") {
    isCapturingEnabled = false;
    persistCaptureState();
    return { ok: true, enabled: isCapturingEnabled };
  }
  return { ok: false, error: "Unsupported content-script message" };
});

observePage();
