import { sha256Hex } from "../shared/hash";

export interface ChatGPTCapturePayload {
  sourceUrl: string;
  sourceConversationId: string | null;
  promptText: string;
  replyText: string;
  promptHash: string;
  replyHash: string;
  capturedAt: string;
}

interface ChatGPTCaptureEngineOptions {
  isAuthenticated: () => boolean;
  isAutoCaptureEnabled: () => boolean;
  submit: (payload: ChatGPTCapturePayload) => Promise<boolean>;
}

interface GenerationState {
  active: true;
  captureEligible: boolean;
  manuallyStopped: boolean;
  startPath: string;
  startConversationId: string | null;
  startPromptId: string | null;
  stableText: string | null;
  stableCount: number;
  extractionRetries: number;
  captureInProgress: boolean;
}

interface AssistantMessage {
  container: Element;
  id: string;
  conversationId: string | null;
  text: string;
}

interface UserMessage {
  container: Element;
  id: string;
  text: string;
}

const SETTLE_DELAY_MS = 5_000;
const RETRY_DELAY_MS = 500;
const MAX_EXTRACTION_RETRIES = 5;
const STABILITY_SAMPLES = 3;
const BASELINE_SCAN_DELAYS = [250, 750, 1_500, 3_000, 6_000];
const SCROLL_SCAN_DELAY_MS = 150;

const SELECTORS = {
  stopButton: [
    'form button[aria-label="Stop"]',
    'form button[data-testid="stop-button"]',
    'button[aria-label="Stop"]',
    'button[data-testid="stop-button"]',
  ].join(", "),
  userContainer: "[data-chatgpt-search-message-ids]",
  userBubble: '[data-user-message-bubble="true"]',
  assistantContainer: "[data-chatgpt-selection-message-id]",
  assistantBubble: '[data-markdown-text-style="assistant-message"]',
};

function debug(event: string, details: Record<string, unknown> = {}): void {
  // Keep logs structural: never emit prompt or reply text to DevTools.
  console.debug(`[shared-memory:chatgpt] ${event}`, details);
}

function extractCleanText(element: Element | null): string {
  if (!element) {
    return "";
  }

  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll(".sr-only, button, [aria-hidden='true']").forEach((node) => node.remove());
  return ((clone as HTMLElement).innerText || clone.textContent || "").trim();
}

function getPromptId(container: Element): string | null {
  const rawId = container.getAttribute("data-chatgpt-search-message-ids");
  return rawId?.trim().split(/\s+/)[0] || null;
}

function getConversationId(container: Element): string | null {
  return container.getAttribute("data-chatgpt-selection-conversation-id") || null;
}

export class ChatGPTCaptureEngine {
  private readonly ignoredOldIds = new Set<string>();
  private readonly capturedIds = new Set<string>();
  private generation: GenerationState | null = null;
  private observer: MutationObserver | null = null;
  private settleTimer: number | undefined;
  private retryTimer: number | undefined;
  private scrollTimer: number | undefined;
  private navigationTimer: number | undefined;
  private lastPath = window.location.pathname;
  private lastConversationId: string | null = null;
  private started = false;

  constructor(private readonly options: ChatGPTCaptureEngineOptions) {}

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;

    // Available only in DevTools; it never persists or exposes message text.
    (window as Window & { __ignoredOldIds?: Set<string> }).__ignoredOldIds = this.ignoredOldIds;
    this.lastConversationId = this.getLatestAssistant()?.conversationId ?? null;
    this.snapshotHistoricalReplies();
    this.scheduleBaselineScans();

    document.addEventListener("pointerdown", this.handleStopInteraction, true);
    document.addEventListener("click", this.handleStopInteraction, true);
    document.addEventListener("scroll", this.scheduleScrollScan, true);
    window.addEventListener("popstate", this.processDomChange);
    window.addEventListener("hashchange", this.processDomChange);
    document.addEventListener("visibilitychange", this.handleVisibilityChange);

    this.observer = new MutationObserver(this.processDomChange);
    this.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "aria-label",
        "data-testid",
        "data-chatgpt-selection-message-id",
        "data-chatgpt-selection-conversation-id",
      ],
    });

    // ChatGPT SPA navigation does not consistently emit popstate.
    this.navigationTimer = window.setInterval(() => this.checkNavigation(), 1_000);
    if (this.isStopButtonVisible()) {
      this.startGeneration(false);
    }
    this.processDomChange();
    debug("started", { historicalReplyCount: this.ignoredOldIds.size });
  }

  setAutoCaptureEnabled(enabled: boolean): void {
    if (!enabled && this.generation?.active) {
      this.generation.captureEligible = false;
      debug("generation-invalidated", { reason: "auto-capture-disabled" });
    }

    // A response already streaming when Auto Capture becomes enabled remains ineligible.
    if (enabled && !this.generation && this.isStopButtonVisible()) {
      this.startGeneration(false);
    }
    this.snapshotHistoricalReplies();
    this.scheduleBaselineScans();
  }

  private getAssistantMessages(): AssistantMessage[] {
    return Array.from(document.querySelectorAll(SELECTORS.assistantContainer)).flatMap((container) => {
      const id = container.getAttribute("data-chatgpt-selection-message-id");
      const bubble = container.querySelector(SELECTORS.assistantBubble);
      const text = extractCleanText(bubble);
      return id && bubble && text
        ? [{ container, id, conversationId: getConversationId(container), text }]
        : [];
    });
  }

  private getUserMessages(): UserMessage[] {
    const seenIds = new Set<string>();
    return Array.from(document.querySelectorAll(SELECTORS.userContainer)).flatMap((container) => {
      const id = getPromptId(container);
      const bubble = container.querySelector(SELECTORS.userBubble);
      const text = extractCleanText(bubble);
      if (!id || !bubble || !text || seenIds.has(id)) {
        return [];
      }
      seenIds.add(id);
      return [{ container, id, text }];
    });
  }

  private getLatestAssistant(): AssistantMessage | null {
    return this.getAssistantMessages().at(-1) ?? null;
  }

  private getLatestUser(): UserMessage | null {
    return this.getUserMessages().at(-1) ?? null;
  }

  private findPrecedingUser(assistant: AssistantMessage): UserMessage | null {
    let match: UserMessage | null = null;
    for (const user of this.getUserMessages()) {
      if (user.container.compareDocumentPosition(assistant.container) & Node.DOCUMENT_POSITION_FOLLOWING) {
        match = user;
      }
    }
    return match;
  }

  private isStopButtonVisible(): boolean {
    return Boolean(document.querySelector(SELECTORS.stopButton));
  }

  private snapshotHistoricalReplies = (): void => {
    if (this.generation?.active) {
      return;
    }
    for (const { id } of this.getAssistantMessages()) {
      this.ignoredOldIds.add(id);
    }
  };

  private scheduleBaselineScans(): void {
    for (const delay of BASELINE_SCAN_DELAYS) {
      window.setTimeout(this.snapshotHistoricalReplies, delay);
    }
  }

  private scheduleScrollScan = (): void => {
    window.clearTimeout(this.scrollTimer);
    this.scrollTimer = window.setTimeout(this.snapshotHistoricalReplies, SCROLL_SCAN_DELAY_MS);
  };

  private startGeneration(captureEligible: boolean): void {
    if (this.generation) {
      return;
    }
    const user = this.getLatestUser();
    this.generation = {
      active: true,
      captureEligible: captureEligible && this.options.isAuthenticated() && this.options.isAutoCaptureEnabled(),
      manuallyStopped: false,
      startPath: window.location.pathname,
      startConversationId: this.getLatestAssistant()?.conversationId ?? null,
      startPromptId: user?.id ?? null,
      stableText: null,
      stableCount: 0,
      extractionRetries: 0,
      captureInProgress: false,
    };
    debug("generation-started", {
      captureEligible: this.generation.captureEligible,
      hasPromptId: Boolean(this.generation.startPromptId),
    });
  }

  private finishGeneration(reason: string, markLatestAsHistorical = true): void {
    if (!this.generation) {
      return;
    }
    this.clearGenerationTimers();
    if (markLatestAsHistorical) {
      const latest = this.getLatestAssistant();
      if (latest) {
        this.ignoredOldIds.add(latest.id);
      }
    }
    this.generation = null;
    this.snapshotHistoricalReplies();
    debug("generation-finished", { reason });
  }

  private clearGenerationTimers(): void {
    window.clearTimeout(this.settleTimer);
    window.clearTimeout(this.retryTimer);
    this.settleTimer = undefined;
    this.retryTimer = undefined;
  }

  private handleStopInteraction = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element) || !target.closest(SELECTORS.stopButton) || !this.generation) {
      return;
    }
    this.generation.manuallyStopped = true;
    debug("generation-manually-stopped");
  };

  private handleVisibilityChange = (): void => {
    if (!document.hidden) {
      this.checkNavigation();
      this.snapshotHistoricalReplies();
      this.processDomChange();
    }
  };

  private checkNavigation = (): boolean => {
    const latest = this.getLatestAssistant();
    const currentPath = window.location.pathname;
    const currentConversationId = latest?.conversationId ?? null;
    const changed = currentPath !== this.lastPath || Boolean(
      this.lastConversationId && currentConversationId && this.lastConversationId !== currentConversationId,
    );

    if (!changed) {
      if (!this.lastConversationId && currentConversationId) {
        this.lastConversationId = currentConversationId;
      }
      return false;
    }

    if (this.generation) {
      this.generation.captureEligible = false;
      this.finishGeneration("conversation-navigation");
    }
    this.lastPath = currentPath;
    this.lastConversationId = currentConversationId;
    this.snapshotHistoricalReplies();
    this.scheduleBaselineScans();
    debug("navigation", { hasConversationId: Boolean(currentConversationId) });
    return true;
  };

  private processDomChange = (): void => {
    this.checkNavigation();
    if (this.isStopButtonVisible()) {
      if (!this.generation) {
        this.startGeneration(true);
      }
      return;
    }

    if (this.generation) {
      this.scheduleCompletion();
      return;
    }
    this.snapshotHistoricalReplies();
  };

  private scheduleCompletion(): void {
    if (!this.generation || this.settleTimer !== undefined) {
      return;
    }
    this.settleTimer = window.setTimeout(() => {
      this.settleTimer = undefined;
      if (!this.generation || this.isStopButtonVisible()) {
        return;
      }
      if (this.generation.manuallyStopped) {
        this.finishGeneration("manual-stop");
        return;
      }
      if (!this.options.isAuthenticated() || !this.options.isAutoCaptureEnabled() || !this.generation.captureEligible) {
        this.finishGeneration("capture-ineligible");
        return;
      }
      void this.checkResponseStability();
    }, SETTLE_DELAY_MS);
  }

  private async checkResponseStability(): Promise<void> {
    const generation = this.generation;
    if (!generation || generation.captureInProgress) {
      return;
    }
    if (this.isStopButtonVisible()) {
      generation.stableText = null;
      generation.stableCount = 0;
      return;
    }
    if (!this.options.isAuthenticated() || !this.options.isAutoCaptureEnabled() || !generation.captureEligible) {
      this.finishGeneration("capture-ineligible");
      return;
    }

    const assistant = this.getLatestAssistant();
    if (!assistant || this.ignoredOldIds.has(assistant.id) || this.capturedIds.has(assistant.id)) {
      this.retryExtraction("assistant-unavailable-or-historical");
      return;
    }
    const prompt = this.findPrecedingUser(assistant);
    if (!prompt) {
      this.retryExtraction("matching-prompt-unavailable");
      return;
    }
    if (generation.startPromptId && prompt.id !== generation.startPromptId) {
      this.retryExtraction("prompt-mismatch");
      return;
    }
    if (generation.startConversationId && assistant.conversationId && generation.startConversationId !== assistant.conversationId) {
      this.finishGeneration("conversation-mismatch");
      return;
    }

    generation.stableCount = generation.stableText === assistant.text ? generation.stableCount + 1 : 1;
    generation.stableText = assistant.text;
    debug("stability-sample", { stableCount: generation.stableCount, replyLength: assistant.text.length });

    if (generation.stableCount < STABILITY_SAMPLES) {
      this.retryExtraction("response-changing");
      return;
    }
    await this.capture(prompt, assistant);
  }

  private retryExtraction(reason: string): void {
    const generation = this.generation;
    if (!generation || generation.captureInProgress || this.retryTimer !== undefined) {
      return;
    }
    if (generation.extractionRetries >= MAX_EXTRACTION_RETRIES) {
      this.finishGeneration(`extraction-retries-exhausted:${reason}`);
      return;
    }
    generation.extractionRetries += 1;
    debug("extraction-retry", { attempt: generation.extractionRetries, reason });
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = undefined;
      void this.checkResponseStability();
    }, RETRY_DELAY_MS);
  }

  private async capture(prompt: UserMessage, assistant: AssistantMessage): Promise<void> {
    const generation = this.generation;
    if (!generation || generation.captureInProgress || this.isStopButtonVisible()) {
      return;
    }
    generation.captureInProgress = true;
    try {
      const capturedAt = new Date().toISOString();
      const delivered = await this.options.submit({
        sourceUrl: window.location.href,
        sourceConversationId: assistant.conversationId ?? window.location.pathname,
        promptText: prompt.text,
        replyText: assistant.text,
        promptHash: await sha256Hex(prompt.text),
        replyHash: await sha256Hex(assistant.text),
        capturedAt,
      });
      if (!delivered) {
        generation.captureInProgress = false;
        this.retryExtraction("service-worker-delivery-failed");
        return;
      }
      this.capturedIds.add(assistant.id);
      this.ignoredOldIds.add(assistant.id);
      this.finishGeneration("captured", false);
      debug("capture-succeeded", { replyId: assistant.id });
    } catch {
      generation.captureInProgress = false;
      this.retryExtraction("capture-exception");
    }
  }
}
