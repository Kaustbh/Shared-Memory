import { sha256Hex } from "../shared/hash";

export interface ClaudeCapturePayload {
  sourceUrl: string;
  sourceConversationId: string | null;
  promptText: string;
  replyText: string;
  promptHash: string;
  replyHash: string;
  capturedAt: string;
}

interface ClaudeCaptureEngineOptions {
  isAuthenticated: () => boolean;
  isAutoCaptureEnabled: () => boolean;
  submit: (payload: ClaudeCapturePayload) => Promise<boolean>;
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
    'button[data-testid="chat-input-stop"]',
    'button[aria-label="Stop response"]',
  ].join(", "),
  userContainer: '[data-cds="UserMessage"]',
  userBubble: '[data-testid="user-message"]',
  assistantContainer: '[data-cds="AssistantMessage"]',
  assistantBubble: '[data-perf-reply-text]',
  assistantProse: '[data-cds="Prose"]',
};

function debug(event: string, details: Record<string, unknown> = {}): void {
  // Never emit conversation text into the page's DevTools console.
  console.debug(`[shared-memory:claude] ${event}`, details);
}

function extractCleanText(element: Element | null): string {
  if (!element) {
    return "";
  }

  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll(".sr-only, button, [aria-hidden='true']").forEach((node) => node.remove());
  return ((clone as HTMLElement).innerText || clone.textContent || "").trim();
}

function getConversationId(): string | null {
  return window.location.pathname.match(/^\/chat\/([^/]+)/)?.[1] ?? null;
}

export class ClaudeCaptureEngine {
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

  constructor(private readonly options: ClaudeCaptureEngineOptions) {}

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;

    // Diagnostic-only state. It holds opaque DOM IDs and is never persisted.
    (window as Window & { __ignoredOldIds?: Set<string> }).__ignoredOldIds = this.ignoredOldIds;
    this.lastConversationId = getConversationId();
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
        "data-turn-key",
        "data-is-streaming",
        "data-cds",
        "style",
        "class",
        "disabled",
        "aria-hidden",
      ],
    });

    // Claude SPA route changes do not consistently emit popstate.
    this.navigationTimer = window.setInterval(() => this.checkNavigation(), 1_000);
    if (this.isStopButtonVisible()) {
      this.startGeneration(false);
    }
    this.processDomChange();
    debug("started", { historicalReplyCount: this.ignoredOldIds.size });
  }

  setAutoCaptureEnabled(enabled: boolean): void {
    if (!enabled && this.generation) {
      this.generation.captureEligible = false;
      debug("generation-invalidated", { reason: "auto-capture-disabled" });
    }

    // A response that began before capture was enabled must never be captured.
    if (enabled && !this.generation && this.isStopButtonVisible()) {
      this.startGeneration(false);
    }
    this.snapshotHistoricalReplies();
    this.scheduleBaselineScans();
  }

  private getAssistantReplyElement(container: Element): Element | null {
    const dedicated = container.querySelector(SELECTORS.assistantBubble);
    if (dedicated && extractCleanText(dedicated)) {
      return dedicated;
    }
    const prose = container.querySelector(SELECTORS.assistantProse);
    if (prose && extractCleanText(prose)) {
      return prose;
    }
    return dedicated ?? prose;
  }

  private getAssistantMessages(): AssistantMessage[] {
    return Array.from(document.querySelectorAll(SELECTORS.assistantContainer)).flatMap((container) => {
      const id = container.getAttribute("data-turn-key")?.trim();
      const reply = this.getAssistantReplyElement(container);
      const text = extractCleanText(reply);
      return id && reply && text ? [{ container, id, text }] : [];
    });
  }

  private getUserMessages(): UserMessage[] {
    const seenIds = new Set<string>();
    return Array.from(document.querySelectorAll(SELECTORS.userContainer)).flatMap((container) => {
      const id = container.getAttribute("data-turn-key")?.trim();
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
    const stopButton = document.querySelector(SELECTORS.stopButton);
    return Boolean(stopButton && stopButton.getClientRects().length > 0);
  }

  private snapshotHistoricalReplies = (): void => {
    if (this.generation) {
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
      startConversationId: getConversationId(),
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

  private clearGenerationTimers(): void {
    window.clearTimeout(this.settleTimer);
    window.clearTimeout(this.retryTimer);
    this.settleTimer = undefined;
    this.retryTimer = undefined;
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
    const currentPath = window.location.pathname;
    const currentConversationId = getConversationId();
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

    const conversationId = getConversationId();
    if (generation.startConversationId && conversationId && generation.startConversationId !== conversationId) {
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
    await this.capture(prompt, assistant, conversationId);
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

  private async capture(prompt: UserMessage, assistant: AssistantMessage, conversationId: string | null): Promise<void> {
    const generation = this.generation;
    if (!generation || generation.captureInProgress || this.isStopButtonVisible()) {
      return;
    }
    generation.captureInProgress = true;
    try {
      const capturedAt = new Date().toISOString();
      const delivered = await this.options.submit({
        sourceUrl: window.location.href,
        sourceConversationId: conversationId,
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
