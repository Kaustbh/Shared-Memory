import { browser } from "../shared/browser";
import { sha256Hex } from "../shared/hash";
import { getActiveThreadId, getCaptureEnabled, getThreadContextCache, getThreads, setCaptureEnabled } from "../shared/storage";
import type { ConversationSnapshot, SiteAdapter } from "./adapters";
import { createAdapter } from "./adapters";
import { ClaudeCaptureEngine, type ClaudeCapturePayload } from "./claude-capture";
import { ChatGPTCaptureEngine, type ChatGPTCapturePayload } from "./chatgpt-capture";

const adapter: SiteAdapter = createAdapter();
let lastSnapshotKey = "";
let lastSelectionKey = "";
let scanTimer: number | undefined;
let userJustSentPrompt = false;
let isCapturingEnabled = false;
let captureStateLoaded = false;
let isAuthenticated = false;
let authStateCheckedAt = 0;
let authStateRequest: Promise<boolean> | null = null;
let contextInvalidated = false;
const AUTH_STATE_REFRESH_INTERVAL_MS = 30_000;
const CAPTURE_ENABLED_STORAGE_KEY = "shared-memory-auto-capture-enabled";

const notificationHostId = "shared-memory-capture-notification";
let notificationHost: HTMLDivElement | null = null;
let notificationRoot: ShadowRoot | null = null;
let notificationInput: HTMLElement | HTMLTextAreaElement | null = null;
let notificationInputWrapper: HTMLElement | null = null;
let notificationHideTimer: number | undefined;
let notificationInteractionPending = false;
let pageScrollListenerBound = false;
let notificationGeneration = 0;

const chatGPTCapture = adapter.site === "chatgpt"
  ? new ChatGPTCaptureEngine({
      isAuthenticated: () => isAuthenticated && !contextInvalidated,
      isAutoCaptureEnabled: () => isCapturingEnabled,
      submit: captureChatGPTTurn,
    })
  : null;

const claudeCapture = adapter.site === "claude"
  ? new ClaudeCaptureEngine({
      isAuthenticated: () => isAuthenticated && !contextInvalidated,
      isAutoCaptureEnabled: () => isCapturingEnabled,
      submit: captureClaudeTurn,
    })
  : null;

async function syncCaptureStateFromStorage(): Promise<boolean> {
  isCapturingEnabled = await getCaptureEnabled();
  captureStateLoaded = true;
  chatGPTCapture?.setAutoCaptureEnabled(isCapturingEnabled);
  claudeCapture?.setAutoCaptureEnabled(isCapturingEnabled);
  return isCapturingEnabled;
}

async function syncAuthenticationState(force = false): Promise<boolean> {
  if (authStateRequest) {
    return authStateRequest;
  }
  if (!force && Date.now() - authStateCheckedAt < AUTH_STATE_REFRESH_INTERVAL_MS) {
    return isAuthenticated;
  }

  const request = (async () => {
    const response = await safeSendMessage({ type: "state/get" });
    if (response?.ok && response.state && typeof response.state === "object") {
      const state = response.state as { authenticated?: boolean };
      isAuthenticated = state.authenticated === true;
      authStateCheckedAt = Date.now();
      if (!isAuthenticated) {
        removeCaptureNotification();
      }
    }
    return isAuthenticated;
  })();
  authStateRequest = request;
  try {
    return await request;
  } finally {
    if (authStateRequest === request) {
      authStateRequest = null;
    }
  }
}

function handleExtensionStorageChange(
  changes: Record<string, browser.Storage.StorageChange>,
  areaName: string,
): void {
  if (areaName !== "local") {
    return;
  }
  const captureChange = changes[CAPTURE_ENABLED_STORAGE_KEY];
  if (captureChange) {
    isCapturingEnabled = captureChange.newValue === true;
    chatGPTCapture?.setAutoCaptureEnabled(isCapturingEnabled);
    claudeCapture?.setAutoCaptureEnabled(isCapturingEnabled);
  }

  const sessionKey = Object.keys(changes).find((key) => key.startsWith("sb-") && key.endsWith("-auth-token"));
  if (!sessionKey) {
    return;
  }

  const storedSession = changes[sessionKey].newValue;
  let hasSession = false;
  if (typeof storedSession === "string") {
    try {
      const parsed: unknown = JSON.parse(storedSession);
      hasSession = Boolean(
        parsed && typeof parsed === "object" &&
        typeof (parsed as { access_token?: unknown }).access_token === "string",
      );
    } catch {
      hasSession = false;
    }
  }

  isAuthenticated = hasSession;
  authStateCheckedAt = Date.now();
  if (!isAuthenticated) {
    removeCaptureNotification();
  }
}

function handlePageScroll(): void {
  removeCaptureNotification();
}

function bindPageScrollListener(): void {
  if (pageScrollListenerBound) {
    return;
  }
  window.addEventListener("scroll", handlePageScroll, { capture: true, passive: true });
  pageScrollListenerBound = true;
}

function removeCaptureNotification(): void {
  window.clearTimeout(notificationHideTimer);
  notificationGeneration += 1;
  if (pageScrollListenerBound) {
    window.removeEventListener("scroll", handlePageScroll, true);
    pageScrollListenerBound = false;
  }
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
  const pill = notificationRoot.querySelector(".pill-container");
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

function setNotificationInteractionPending(): void {
  notificationInteractionPending = true;
  window.setTimeout(() => {
    notificationInteractionPending = false;
  }, 0);
}

function showPillFeedback(message: string): void {
  const button = notificationRoot?.querySelector(".insert-context-button") as HTMLButtonElement | null;
  if (!button) {
    return;
  }
  button.textContent = message;
  button.title = message;
}

function formatSummaryForComposer(summaryText: string, threadTitle: string): string {
  try {
    const parsed: unknown = JSON.parse(summaryText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return `[Thread Summary - ${threadTitle}]\n\n${summaryText}\n\n---\nWith this context in mind, please help me with:`;
    }
    const labels: Record<string, string> = {
      project_identity: "Project",
      objective: "Objective",
      current_state: "Current State",
      decisions: "Decisions",
      constraints: "Constraints",
      assumptions: "Assumptions",
      rejected_approaches: "Rejected Approaches",
      open_questions: "Open Questions",
      current_task: "Current Task",
    };
    const body = Object.entries(parsed as Record<string, unknown>)
      .map(([key, value]) => {
        const values = (Array.isArray(value) ? value : [value])
          .filter((entry): entry is string => typeof entry === "string" && Boolean(entry.trim()))
          .map((entry) => entry.trim());
        if (values.length === 0) {
          return "";
        }
        const label = labels[key] ?? key.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
        const content = values.length > 1 ? values.map((entry) => `- ${entry}`).join("\n") : values[0];
        return `### ${label}\n${content}`;
      })
      .filter(Boolean)
      .join("\n\n");
    return body
      ? `[Thread Summary - ${threadTitle}]\n\n${body}\n\n---\nWith this context in mind, please help me with:`
      : `[Thread Summary - ${threadTitle}]\n\n${summaryText}\n\n---\nWith this context in mind, please help me with:`;
  } catch {
    return `[Thread Summary - ${threadTitle}]\n\n${summaryText}\n\n---\nWith this context in mind, please help me with:`;
  }
}

async function insertThreadContext(input: HTMLElement | HTMLTextAreaElement): Promise<void> {
  if (!isAuthenticated) {
    showPillFeedback("Sign in to use thread context.");
    return;
  }
  // Keep the focused composer because interacting with the pill can close its UI.
  const targetInput = notificationInput ?? input;
  const button = notificationRoot?.querySelector(".insert-context-button") as HTMLButtonElement | null;
  if (button?.disabled) {
    return;
  }
  if (button) {
    button.disabled = true;
  }
  showPillFeedback("Loading thread context…");

  try {
    const activeThreadId = await getActiveThreadId();
    if (!activeThreadId) {
      showPillFeedback("Select a thread in Shared Memory first.");
      return;
    }

    const context = await getThreadContextCache(activeThreadId);
    const summaryText = context?.summary?.summary_text;
    if (typeof summaryText !== "string" || !summaryText.trim()) {
      showPillFeedback("No cached rolling summary.");
      return;
    }

    const thread = (await getThreads()).find((entry) => entry.id === activeThreadId);
    if (!targetInput.isConnected) {
      showPillFeedback("Chat input is unavailable.");
      return;
    }
    await adapter.insertText(`${formatSummaryForComposer(summaryText, thread?.title ?? "Active Thread")}\n`, targetInput);
  } catch {
    showPillFeedback("Unable to insert context.");
  } finally {
    if (button?.isConnected) {
      button.disabled = false;
      window.setTimeout(() => {
        if (button.isConnected && !button.disabled) {
          button.textContent = "Insert Context";
          button.title = "Insert active thread summary";
        }
      }, 1600);
    }
  }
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
      .pill-container {
        align-items: center;
                background: rgba(64, 64, 64, 0.85);
border: 1px solid rgba(0, 0, 0, 1);
        // border: 1px solid color-mix(in srgb, var(--accent, #7ee7c5) 32%, transparent);
        border-radius: 999px;
        box-shadow: 0 8px 24px rgba(7, 17, 31, 0.24);
        display: inline-flex;
        height: 32px;
        max-width: min(360px, calc(100vw - 24px));
        padding: 2px 4px;
        white-space: nowrap;
      }
      .pill-segment {
        align-items: center;
        background: transparent;
        border: 0;
//         background: rgba(255, 45, 120, 0.1);
// border: 1px solid rgba(255, 45, 120, 0.3);
        border-radius: 999px;
        color: #e2e8f0;
        cursor: pointer;
        display: inline-flex;
        font: 600 12px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        gap: 6px;
        height: 28px;
        padding: 4px 10px;
        transition: color 180ms ease, background 180ms ease;
      }
      .pill-segment:hover { background: rgba(255, 255, 255, 0.06); color: #7ee7c5; }
      .status-active { color: #7ee7c5; }
      .status-inactive { color: rgba(252, 211, 77, 0.9); }
      .divider { background: rgb(255, 255, 255); height: 14px; margin: 0 2px; width: 1px; }
      .insert-context-button:disabled { cursor: wait; opacity: 0.6;}
    `;
    shadowRoot.appendChild(style);
    const contextButton = document.createElement("button");
    contextButton.type = "button";
    contextButton.className = "pill-segment insert-context-button";
    contextButton.textContent = "Insert Context";
    contextButton.title = "Insert active thread summary";
    const container = document.createElement("div");
    container.className = "pill-container";
    const statusButton = document.createElement("button");
    statusButton.type = "button";
    statusButton.className = "pill-segment status-button";
    const statusIcon = document.createElement("span");
    const statusText = document.createElement("span");
    statusButton.append(statusIcon, statusText);
    const divider = document.createElement("div");
    divider.className = "divider";
    divider.setAttribute("aria-hidden", "true");
    const dividerAfterContext = document.createElement("div");
    dividerAfterContext.className = "divider";
    dividerAfterContext.setAttribute("aria-hidden", "true");
    const dismissButton = document.createElement("button");
    dismissButton.type = "button";
    dismissButton.className = "pill-segment dismiss-button";
    dismissButton.setAttribute("aria-label", "Dismiss notification");
    dismissButton.title = "Dismiss";
    dismissButton.innerHTML = "<svg width=\"12\" height=\"12\" viewBox=\"0 0 12 12\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.75\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"M2.5 2.5l7 7M9.5 2.5l-7 7\"/></svg>";
    container.append(statusButton, divider, contextButton, dividerAfterContext, dismissButton);
    shadowRoot.append(container);
    const toggleFromPill = async (): Promise<void> => {
      isCapturingEnabled = !(await getCaptureEnabled());
      await setCaptureEnabled(isCapturingEnabled);
      showCaptureNotification(input);
    };
    statusButton.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      setNotificationInteractionPending();
      void toggleFromPill();
    });
    contextButton.addEventListener("click", (event) => {
      event.stopPropagation();
      setNotificationInteractionPending();
      void insertThreadContext(input);
    });
    dismissButton.addEventListener("click", (event) => {
      event.stopPropagation();
      removeCaptureNotification();
    });
  }

  showCaptureNotification(input);
}

function showCaptureNotification(input: HTMLElement | HTMLTextAreaElement): void {
  if (!notificationRoot) {
    return;
  }
  const statusButton = notificationRoot.querySelector(".status-button") as HTMLButtonElement | null;
  const statusIcon = statusButton?.querySelector("span:first-child");
  const statusText = statusButton?.querySelector("span:last-child");
  if (!statusButton || !statusIcon || !statusText) {
    return;
  }
  window.clearTimeout(notificationHideTimer);
  statusButton.className = `pill-segment status-button ${isCapturingEnabled ? "status-active" : "status-inactive"}`;
  statusIcon.textContent = isCapturingEnabled ? "🟢" : "⚠️";
  statusText.textContent = isCapturingEnabled ? "Auto-Capture Active" : "Auto-Capture is Off";
  positionCaptureNotification();
  if (isCapturingEnabled) {
    notificationHideTimer = window.setTimeout(removeCaptureNotification, 5000);
  }
  bindPageScrollListener();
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
  const isInputFocused = document.activeElement === input || input.contains(document.activeElement);
  if (!isInputFocused) {
    return;
  }
  void (async () => {
    if (!(await syncAuthenticationState())) {
      return;
    }
    const activeElement = document.activeElement;
    const inputIsActive = input.isConnected && (
      activeElement === input || input.contains(activeElement)
    );
    if (!inputIsActive) {
      return;
    }
    renderCaptureNotification(input);
  })();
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
  if (adapter.site === "chatgpt" || adapter.site === "claude") {
    return;
  }
  if (e.key === "Enter" && !e.shiftKey) {
    const target = e.target as Element;
    if (target.tagName === "TEXTAREA" || target.hasAttribute("contenteditable")) {
      userJustSentPrompt = true;
    }
  }
}, { capture: true });

window.addEventListener("mousedown", (e) => {
  if (adapter.site === "chatgpt" || adapter.site === "claude") {
    return;
  }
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

async function captureChatGPTTurn(payload: ChatGPTCapturePayload): Promise<boolean> {
  const activeThreadId = await getActiveThreadId();
  if (!activeThreadId) {
    return false;
  }

  const response = await safeSendMessage({
    type: "capture/turn",
    payload: {
      thread_id: activeThreadId,
      source_site: "chatgpt",
      source_url: payload.sourceUrl,
      prompt_text: payload.promptText,
      reply_text: payload.replyText,
      prompt_hash: payload.promptHash,
      reply_hash: payload.replyHash,
      capture_method: "chatgpt_generation_lifecycle",
      is_partial: false,
      captured_at: payload.capturedAt,
      response_completed_at: payload.capturedAt,
    },
  });
  return response?.ok === true;
}

async function captureClaudeTurn(payload: ClaudeCapturePayload): Promise<boolean> {
  const activeThreadId = await getActiveThreadId();
  if (!activeThreadId) {
    return false;
  }

  const response = await safeSendMessage({
    type: "capture/turn",
    payload: {
      thread_id: activeThreadId,
      source_site: "claude",
      source_url: payload.sourceUrl,
      prompt_text: payload.promptText,
      reply_text: payload.replyText,
      prompt_hash: payload.promptHash,
      reply_hash: payload.replyHash,
      capture_method: "claude_generation_lifecycle",
      is_partial: false,
      captured_at: payload.capturedAt,
      response_completed_at: payload.capturedAt,
    },
  });
  return response?.ok === true;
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
  if ((adapter.site === "chatgpt" || adapter.site === "claude") || !captureStateLoaded || !isAuthenticated) return;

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
  if (adapter.site !== "chatgpt" && adapter.site !== "claude") {
    const observer = new MutationObserver(() => scan());
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    window.addEventListener("focus", () => scan());
  }
  window.addEventListener("focus", handleComposerFocus, { capture: true });
  window.addEventListener("blur", handleComposerBlur, { capture: true });
  document.addEventListener("mousedown", handleGlobalMouseDown, { capture: true });
  window.addEventListener("resize", positionCaptureNotification);
  browser.storage.onChanged.addListener(handleExtensionStorageChange);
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
  void Promise.all([syncAuthenticationState(), syncCaptureStateFromStorage()]).then(() => {
    if (chatGPTCapture) {
      chatGPTCapture.start();
      return;
    }
    if (claudeCapture) {
      claudeCapture.start();
      return;
    }
    scan();
  });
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
    if (!(await syncAuthenticationState())) {
      return { ok: true, enabled: false };
    }
    return { ok: true, enabled: await syncCaptureStateFromStorage() };
  }
  if (message.type === "capture/toggle") {
    if (!(await syncAuthenticationState())) {
      return { ok: false, error: "Sign in to use Auto-Capture" };
    }
    isCapturingEnabled = !(await getCaptureEnabled());
    await setCaptureEnabled(isCapturingEnabled);
    chatGPTCapture?.setAutoCaptureEnabled(isCapturingEnabled);
    claudeCapture?.setAutoCaptureEnabled(isCapturingEnabled);
    return { ok: true, enabled: isCapturingEnabled };
  }
  if (message.type === "capture/disable") {
    isCapturingEnabled = false;
    await setCaptureEnabled(false);
    chatGPTCapture?.setAutoCaptureEnabled(false);
    claudeCapture?.setAutoCaptureEnabled(false);
    return { ok: true, enabled: isCapturingEnabled };
  }
  return { ok: false, error: "Unsupported content-script message" };
});

observePage();
