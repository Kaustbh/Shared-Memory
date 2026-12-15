
(() => {
  'use strict';

  // ============================================================
  // CONFIGURATION
  // ============================================================

  const CONFIG = {
    SETTLE_DELAY_MS: 5000,
    RETRY_DELAY_MS: 500,
    MAX_EXTRACTION_RETRIES: 5,
    STABILITY_SAMPLES: 3,

    ENABLED_KEY: 'auto_capture_enabled',
    STORAGE_PREFIX: 'captured_turn:',

    BASELINE_SCAN_DELAYS: [250, 750, 1500, 3000, 6000],

    SCROLL_SCAN_DELAY_MS: 150
  };


  // ============================================================
  // CLAUDE DOM SELECTORS
  // ============================================================

  const SELECTORS = {
    stopButton: [
      'button[data-testid="chat-input-stop"]',
      'button[aria-label="Stop response"]'
    ].join(', '),

    userContainer: '[data-cds="UserMessage"]',
    userBubble: '[data-testid="user-message"]',

    aiContainer: '[data-cds="AssistantMessage"]',
    aiBubble: '[data-perf-reply-text]'
  };


  // ============================================================
  // STATE
  // ============================================================

  // This Set is initialized once per page load.
  // Never clear it during this page session.
  const ignoredOldIds = new Set();

  window.__ignoredOldIds = ignoredOldIds;

  let isAutoCaptureEnabled = false;
  let isInitialized = false;

  let generation = null;

  let settleTimer = null;
  let retryTimer = null;
  let scrollScanTimer = null;

  let observer = null;

  let lastPath = window.location.pathname;
  let lastConversationId = null;


  // ============================================================
  // BASIC HELPERS
  // ============================================================

  function getAssistantReplyElement(container) {
    if (!container) return null;

    // Claude can render the reply in either of these DOM shapes:
    // 1. A dedicated [data-perf-reply-text] element.
    // 2. A [data-cds="Prose"] element without that attribute.
    // Prefer the dedicated reply element when it contains text.
    const replyElement = container.querySelector(SELECTORS.aiBubble);

    if (replyElement && extractCleanText(replyElement)) {
      return replyElement;
    }

    // Fallback for the alternate Prose renderer.
    const proseElement = container.querySelector('[data-cds="Prose"]');

    if (proseElement && extractCleanText(proseElement)) {
      return proseElement;
    }

    // Return an empty candidate as a last resort so the normal retry
    // path can handle content that has not finished rendering yet.
    return replyElement || proseElement || null;
  }


  function getAssistantContainers() {
    return Array.from(
      document.querySelectorAll(SELECTORS.aiContainer)
    ).filter(container => {
      const id = container.getAttribute('data-turn-key');

      return id && getAssistantReplyElement(container);
    });
  }


  function getUserContainers() {
    const containers = Array.from(
      document.querySelectorAll(SELECTORS.userContainer)
    );

    const seenIds = new Set();

    return containers.filter(container => {
      const bubble = container.querySelector(SELECTORS.userBubble);

      if (!bubble) return false;

      const id = getPromptId(container);

      if (!id || seenIds.has(id)) return false;

      seenIds.add(id);
      return true;
    });
  }


  function getPromptId(container) {
    if (!container) return null;

    return container.getAttribute('data-turn-key') || null;
  }


  function getLatestUserContainer() {
    const users = getUserContainers();

    return users.length
      ? users[users.length - 1]
      : null;
  }


  function getLatestAssistantContainer() {
    const assistants = getAssistantContainers();

    return assistants.length
      ? assistants[assistants.length - 1]
      : null;
  }


  function getConversationId() {
    // Claude conversation URLs look like:
    // /chat/fa41b797-8c66-48b8-b633-513b62deda8e
    //
    // The /new route does not have a conversation ID.

    const match = window.location.pathname.match(
      /^\/chat\/([^/]+)/
    );

    return match ? match[1] : null;
  }


  function extractCleanText(element) {
    if (!element) return '';

    const clone = element.cloneNode(true);

    clone.querySelectorAll(
      '.sr-only, button, [aria-hidden="true"]'
    ).forEach(el => el.remove());

    return (
      clone.innerText ||
      clone.textContent ||
      ''
    ).trim();
  }


  function findPrecedingUserContainer(aiContainer) {
    if (!aiContainer) return null;

    const users = getUserContainers();

    let matchedUser = null;

    for (const userEl of users) {
      if (
        userEl.compareDocumentPosition(aiContainer) &
        Node.DOCUMENT_POSITION_FOLLOWING
      ) {
        matchedUser = userEl;
      }
    }

    return matchedUser;
  }


  function isStopButtonVisible() {
    const stopButton = document.querySelector(
      SELECTORS.stopButton
    );

    if (!stopButton) return false;

    return stopButton.getClientRects().length > 0;
  }


  // ============================================================
  // APPEND-ONLY HISTORICAL BASELINE
  // ============================================================

  function addToIgnoredOldIds(id) {
    if (!id || ignoredOldIds.has(id)) return;

    ignoredOldIds.add(id);

    console.log(
      '📌 [Claude Extractor] Added historical reply ID:',
      id
    );
  }


  function snapshotExistingDomIds() {
    // Never classify assistant messages as historical
    // while a generation is being tracked.
    if (generation?.active) return;

    const assistants = getAssistantContainers();

    for (const container of assistants) {
      const replyId = container.getAttribute('data-turn-key');

      addToIgnoredOldIds(replyId);
    }
  }


  function scheduleBaselineScans() {
    for (const delay of CONFIG.BASELINE_SCAN_DELAYS) {
      setTimeout(() => {
        snapshotExistingDomIds();
      }, delay);
    }
  }


  function scheduleScrollBaselineScan() {
    clearTimeout(scrollScanTimer);

    scrollScanTimer = setTimeout(() => {
      snapshotExistingDomIds();
    }, CONFIG.SCROLL_SCAN_DELAY_MS);
  }


  // ============================================================
  // GENERATION LIFECYCLE
  // ============================================================

  function startGeneration(captureEligible) {
    if (generation?.active) return;

    const latestUser = getLatestUserContainer();

    generation = {
      active: true,

      // This eligibility can only change from true to false.
      captureEligible: Boolean(captureEligible),

      manuallyStopped: false,

      startPath: window.location.pathname,

      startConversationId: getConversationId(),

      startPromptId: getPromptId(latestUser),

      stableText: null,
      stableCount: 0,
      extractionRetries: 0
    };

    console.log(
      '🔵 [Claude Extractor] Generation started',
      {
        captureEligible: generation.captureEligible,
        promptId: generation.startPromptId
      }
    );
  }


  function invalidateGeneration(reason) {
    if (!generation?.active) return;

    // Once invalidated, enabling Auto Capture again
    // must never make this generation eligible.
    generation.captureEligible = false;

    console.log(
      '⚠️ [Claude Extractor] Generation invalidated:',
      reason
    );
  }


  function clearGenerationTimers() {
    clearTimeout(settleTimer);
    clearTimeout(retryTimer);

    settleTimer = null;
    retryTimer = null;
  }


  function finishDiscardedGeneration(reason) {
    if (!generation) return;

    console.log(
      '⚠️ [Claude Extractor] Generation discarded:',
      reason
    );

    clearGenerationTimers();

    const latestAssistant = getLatestAssistantContainer();

    if (latestAssistant) {
      addToIgnoredOldIds(
        latestAssistant.getAttribute('data-turn-key')
      );
    }

    generation = null;

    snapshotExistingDomIds();
  }


  // ============================================================
  // MANUAL STOP DETECTION
  // ============================================================

  function handleStopInteraction(event) {
    const target = event.target;

    if (!(target instanceof Element)) return;

    if (!target.closest(SELECTORS.stopButton)) return;

    if (!generation?.active) return;

    generation.manuallyStopped = true;

    console.log(
      '⚠️ [Claude Extractor] User manually stopped generation'
    );
  }


  // ============================================================
  // COMPLETION DETECTION
  // ============================================================

  function scheduleCompletion() {
    if (!generation?.active) return;

    clearTimeout(settleTimer);

    settleTimer = setTimeout(() => {
      settleTimer = null;

      if (!generation?.active) return;

      // Generation may have resumed during the settling period.
      if (isStopButtonVisible()) {
        return;
      }

      if (generation.manuallyStopped) {
        finishDiscardedGeneration('Manual Stop');
        return;
      }

      if (!isAutoCaptureEnabled || !generation.captureEligible) {
        finishDiscardedGeneration(
          'Auto Capture disabled or generation ineligible'
        );
        return;
      }

      checkResponseStability();
    }, CONFIG.SETTLE_DELAY_MS);
  }


  function checkResponseStability() {
    if (!generation?.active) return;

    if (!isAutoCaptureEnabled || !generation.captureEligible) {
      finishDiscardedGeneration('Capture no longer eligible');
      return;
    }

    // A tool call or another generation phase may have resumed.
    if (isStopButtonVisible()) {
      generation.stableText = null;
      generation.stableCount = 0;
      return;
    }

    const latestAssistant = getLatestAssistantContainer();

    if (!latestAssistant) {
      retryExtraction('Assistant container not found');
      return;
    }

    const replyId = latestAssistant.getAttribute('data-turn-key');

    const replyElement = getAssistantReplyElement(latestAssistant);
    const replyText = extractCleanText(replyElement);

    if (!replyId || !replyText) {
      retryExtraction('Reply ID or reply text is empty');
      return;
    }

    // Never capture an already-known historical response.
    if (ignoredOldIds.has(replyId)) {
      finishDiscardedGeneration(
        'Reply already in historical baseline'
      );
      return;
    }

    const matchedUser = findPrecedingUserContainer(latestAssistant);

    const promptId = getPromptId(matchedUser);

    const promptText = extractCleanText(
      matchedUser?.querySelector(SELECTORS.userBubble)
    );

    if (!promptId || !promptText) {
      retryExtraction('Prompt ID or prompt text is empty');
      return;
    }

    // Make sure this reply belongs to the prompt that started
    // the generation we are tracking.
    if (
      generation.startPromptId &&
      promptId !== generation.startPromptId
    ) {
      retryExtraction('Prompt does not match generation');
      return;
    }

    const conversationId = getConversationId();

    if (
      generation.startConversationId &&
      conversationId &&
      generation.startConversationId !== conversationId
    ) {
      finishDiscardedGeneration('Conversation changed');
      return;
    }

    // Require consecutive identical samples.
    if (generation.stableText === replyText) {
      generation.stableCount++;
    } else {
      generation.stableText = replyText;
      generation.stableCount = 1;
    }

    console.log(
      '🔍 [Claude Extractor] Response stability check:',
      {
        replyId,
        textLength: replyText.length,
        stableCount: generation.stableCount
      }
    );

    if (
      generation.stableCount >= CONFIG.STABILITY_SAMPLES
    ) {
      saveNewCompletedTurn({
        latestAssistant,
        promptId,
        promptText,
        replyId,
        replyText,
        conversationId
      });

      return;
    }

    retryExtraction('Waiting for stable response text');
  }


  function retryExtraction(reason) {
    if (!generation?.active) return;

    if (
      generation.extractionRetries >=
      CONFIG.MAX_EXTRACTION_RETRIES
    ) {
      finishDiscardedGeneration(
        `Maximum extraction retries reached: ${reason}`
      );

      return;
    }

    generation.extractionRetries++;

    console.log(
      '🔄 [Claude Extractor] Retrying extraction:',
      {
        attempt: generation.extractionRetries,
        reason
      }
    );

    clearTimeout(retryTimer);

    retryTimer = setTimeout(() => {
      retryTimer = null;

      if (!generation?.active) return;

      // If generation resumed, wait for it to finish again.
      if (isStopButtonVisible()) {
        generation.stableText = null;
        generation.stableCount = 0;
        return;
      }

      checkResponseStability();
    }, CONFIG.RETRY_DELAY_MS);
  }


  // ============================================================
  // STORAGE
  // ============================================================

  function getStorageKey(conversationId, replyId) {
    return (
      CONFIG.STORAGE_PREFIX +
      encodeURIComponent(conversationId || 'unknown') +
      ':' +
      encodeURIComponent(replyId)
    );
  }


  function storageGet(key) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get(key, result => {
        if (chrome.runtime.lastError) {
          reject(chrome.runtime.lastError);
          return;
        }

        resolve(result[key] || null);
      });
    });
  }


  function storageSet(key, value) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.set(
        { [key]: value },
        () => {
          if (chrome.runtime.lastError) {
            reject(chrome.runtime.lastError);
            return;
          }

          resolve();
        }
      );
    });
  }


  async function persistTurn(newTurn) {
    const storageKey = getStorageKey(
      newTurn.conversationId,
      newTurn.replyId
    );

    try {
      // Unique per-turn key: no shared-array read-modify-write.
      const existing = await storageGet(storageKey);

      if (existing) {
        console.log(
          'ℹ️ [Claude Extractor] Turn already stored:',
          newTurn.replyId
        );

        return true;
      }

      await storageSet(storageKey, newTurn);

      console.log(
        '✅ [Claude Extractor] Stored new turn:',
        newTurn
      );

      return true;

    } catch (error) {
      console.error(
        '❌ [Claude Extractor] Storage failed:',
        error
      );

      return false;
    }
  }


  // ============================================================
  // SAVE COMPLETED TURN
  // ============================================================

  async function saveNewCompletedTurn(data) {
    if (!generation?.active) return;

    if (!isAutoCaptureEnabled || !generation.captureEligible) {
      finishDiscardedGeneration(
        'Capture disabled before saving'
      );
      return;
    }

    // Final verification immediately before storage.
    if (isStopButtonVisible()) {
      generation.stableText = null;
      generation.stableCount = 0;
      return;
    }

    const {
      latestAssistant,
      promptId,
      promptText,
      replyId,
      replyText,
      conversationId
    } = data;

    if (
      !latestAssistant ||
      !promptId ||
      !promptText ||
      !replyId ||
      !replyText
    ) {
      retryExtraction('Final validation failed');
      return;
    }

    if (ignoredOldIds.has(replyId)) {
      finishDiscardedGeneration('Reply already captured');
      return;
    }

    const newTurn = {
      platform: 'claude',
      conversationId,
      url: window.location.href,
      timestamp: new Date().toISOString(),
      promptId,
      prompt: promptText,
      replyId,
      reply: replyText
    };

    const stored = await persistTurn(newTurn);

    // Generation may have been invalidated while storage was pending.
    if (!generation?.active) return;

    if (!stored) {
      // Do not add the ID to the baseline on storage failure.
      // This allows a future attempt instead of silently losing it.
      finishDiscardedGeneration('Storage failed');
      return;
    }

    // Only mark the ID after storage succeeds.
    addToIgnoredOldIds(replyId);

    generation = null;

    clearGenerationTimers();

    // Immediately append any other currently rendered historical IDs.
    snapshotExistingDomIds();
  }


  // ============================================================
  // NAVIGATION DETECTION
  // ============================================================

  function checkNavigationChange() {
    const currentPath = window.location.pathname;

    const currentConversationId = getConversationId();

    const pathChanged = currentPath !== lastPath;

    const conversationChanged = Boolean(
      lastConversationId &&
      currentConversationId &&
      lastConversationId !== currentConversationId
    );

    if (pathChanged || conversationChanged) {
      console.log(
        '🔀 [Claude Extractor] Navigation detected',
        {
          previousPath: lastPath,
          currentPath,
          previousConversationId: lastConversationId,
          currentConversationId
        }
      );

      // Do not clear ignoredOldIds.
      // It remains append-only for the whole page session.
      if (generation?.active) {
        invalidateGeneration('Conversation navigation');
        finishDiscardedGeneration('Conversation navigation');
      }

      lastPath = currentPath;
      lastConversationId = currentConversationId;

      snapshotExistingDomIds();
      scheduleBaselineScans();

      return true;
    }

    if (!lastConversationId && currentConversationId) {
      lastConversationId = currentConversationId;
    }

    return false;
  }


  // ============================================================
  // DOM PROCESSING
  // ============================================================

  function processDomChange() {
    if (!isInitialized) return;

    checkNavigationChange();

    const streamingNow = isStopButtonVisible();

    // Case 1: Generation is active.
    if (streamingNow) {
      if (!generation?.active) {
        // If generation was already running when Auto Capture
        // was enabled or the script initialized, it is ineligible.
        startGeneration(isAutoCaptureEnabled);
      }

      return;
    }

    // Case 2: A generation was active and Stop disappeared.
    if (generation?.active) {
      if (generation.manuallyStopped) {
        scheduleCompletion();
        return;
      }

      if (generation.captureEligible) {
        scheduleCompletion();
        return;
      }

      // Even ineligible generations must be cleaned up.
      scheduleCompletion();
      return;
    }

    // Case 3: Idle page. Add newly discovered historical IDs.
    snapshotExistingDomIds();
  }


  // ============================================================
  // AUTO CAPTURE TOGGLE
  // ============================================================

  function setAutoCapture(enabled) {
    const wasEnabled = isAutoCaptureEnabled;

    isAutoCaptureEnabled = Boolean(enabled);

    if (!isAutoCaptureEnabled) {
      // Turning OFF permanently invalidates the current generation.
      if (generation?.active) {
        invalidateGeneration('Auto Capture turned OFF');
      }

      console.log(
        '🔴 [Claude Extractor] Auto Capture OFF'
      );

      return;
    }

    console.log(
      '🟢 [Claude Extractor] Auto Capture ON'
    );

    // IMPORTANT:
    // Do not clear ignoredOldIds here.
    // Do not recreate the Set.
    // Do not restore eligibility for an already active generation.

    if (!wasEnabled && !generation?.active && isStopButtonVisible()) {
      // Generation was already in progress when Auto Capture
      // was switched ON. Do not capture it.
      startGeneration(false);
    }

    // Append currently rendered historical IDs.
    snapshotExistingDomIds();

    scheduleBaselineScans();

    processDomChange();
  }


  // ============================================================
  // OBSERVER INITIALIZATION
  // ============================================================

  function startObserver() {
    if (!document.body) {
      document.addEventListener(
        'DOMContentLoaded',
        startObserver,
        { once: true }
      );

      return;
    }

    // Detect manual Stop interaction.
    document.addEventListener(
      'pointerdown',
      handleStopInteraction,
      true
    );

    document.addEventListener(
      'click',
      handleStopInteraction,
      true
    );

    // Detect dynamically rendered messages and Stop button changes.
    observer = new MutationObserver(() => {
      processDomChange();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'aria-label',
        'data-testid',
        'data-turn-key',
        'data-is-streaming',
        'data-cds',
        'style',
        'class',
        'disabled',
        'aria-hidden'
      ]
    });

    // Detect historical messages loaded while scrolling.
    document.addEventListener(
      'scroll',
      scheduleScrollBaselineScan,
      true
    );

    // Detect SPA navigation.
    window.addEventListener('popstate', processDomChange);
    window.addEventListener('hashchange', processDomChange);

    // Reconcile when returning to the Claude tab.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        processDomChange();
        snapshotExistingDomIds();
      }
    });

    // Fallback for SPA route changes that do not trigger popstate.
    setInterval(() => {
      checkNavigationChange();
    }, 1000);

    // Initialize conversation metadata.
    lastConversationId = getConversationId();

    // Baseline initialization happens once per page load.
    snapshotExistingDomIds();

    scheduleBaselineScans();

    // If generation was already running when the content script
    // initialized, do not capture that generation.
    if (isStopButtonVisible()) {
      startGeneration(false);
    }

    console.log(
      '👀 [Claude Extractor] DOM observer started'
    );

    processDomChange();
  }


  // ============================================================
  // INITIALIZATION
  // ============================================================

  function init() {
    if (
      typeof chrome !== 'undefined' &&
      chrome.storage?.local
    ) {
      chrome.storage.local.get(
        { [CONFIG.ENABLED_KEY]: false },
        result => {
          isAutoCaptureEnabled = Boolean(
            result[CONFIG.ENABLED_KEY]
          );

          isInitialized = true;

          startObserver();

          if (isAutoCaptureEnabled) {
            console.log(
              '🟢 [Claude Extractor] Auto Capture already enabled'
            );
          }
        }
      );

      chrome.storage.onChanged.addListener(
        (changes, area) => {
          if (
            area === 'local' &&
            changes[CONFIG.ENABLED_KEY]
          ) {
            setAutoCapture(
              Boolean(changes[CONFIG.ENABLED_KEY].newValue)
            );
          }
        }
      );

    } else {
      // DevTools Console fallback.
      isAutoCaptureEnabled = true;
      isInitialized = true;

      console.log(
        '🧪 [Claude Extractor] DevTools testing mode'
      );

      startObserver();
    }
  }


  init();

})();
