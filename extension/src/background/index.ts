import * as Sentry from "@sentry/browser";
import { browser } from "../shared/browser";
import { sha256Hex } from "../shared/hash";
import type { MessageRequest, MessageResponse } from "../shared/messages";
import { getActiveThreadId } from "../shared/storage";
import { buildState, completeEmailVerification, createManualMemory, createThread, enqueueEvent, flushQueue, getThreadMemories, getThreadSummary, getThreadContext, listThreads, logout, saveApiSettings, searchMemories, selectThread, signInWithGoogle, signInWithPassword, signUp } from "./api";

function normalizeApiOrigin(rawApiBaseUrl: string): string {
  const value = rawApiBaseUrl.trim();
  if (!value) {
    throw new Error("API base URL is not configured");
  }
  if (/^https?:\/\//i.test(value)) {
    return new URL(value).origin;
  }
  const inferred = value.startsWith("localhost") || value.startsWith("127.0.0.1") ? `http://${value}` : `https://${value}`;
  return new URL(inferred).origin;
}

const sentryDsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
if (sentryDsn) {
  Sentry.init({ dsn: sentryDsn, tracesSampleRate: 0.1 });
}

function shouldCaptureException(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return true;
  }
  const expectedMessages = [
    "API base URL is not configured",
    "Authentication expired",
    "Unknown message type",
  ];
  return !expectedMessages.includes(error.message);
}

const SAVE_TO_SHARED_MEMORY_MENU_ID = "saveToSharedMemory";

async function ensureSaveToSharedMemoryMenu(): Promise<void> {
  const menu = {
    id: SAVE_TO_SHARED_MEMORY_MENU_ID,
    title: "Save to Shared Memory",
    contexts: ["selection"] as const,
  };

  try {
    await browser.contextMenus.update(SAVE_TO_SHARED_MEMORY_MENU_ID, menu);
  } catch {
    await browser.contextMenus.create(menu);
  }
}

async function openDashboardPage(): Promise<void> {
  const dashboardUrl = browser.runtime.getURL("popup.html");
  const tabs = await browser.tabs.query({});
  const existingTab = tabs.find((tab) => tab.id !== undefined && tab.url === dashboardUrl);
  if (existingTab?.id !== undefined) {
    await browser.tabs.update(existingTab.id, { active: true });
    return;
  }
  await browser.tabs.create({ url: dashboardUrl, active: true });
}

browser.runtime.onInstalled.addListener(() => {
  void ensureSaveToSharedMemoryMenu().catch((error) => {
    if (shouldCaptureException(error)) {
      Sentry.captureException(error);
    }
  });
  browser.alarms.create("flush-queue", { periodInMinutes: 1 });
});

browser.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== SAVE_TO_SHARED_MEMORY_MENU_ID) {
    return;
  }

  const selectedText = info.selectionText?.trim() ?? "";
  if (!selectedText) {
    return;
  }

  void (async () => {
    const threadId = await getActiveThreadId();
    if (!threadId) {
      throw new Error("Select a thread first");
    }

    let sourceSite: string | null = null;
    if (tab?.url) {
      try {
        sourceSite = new URL(tab.url).hostname || null;
      } catch {
        sourceSite = null;
      }
    }

    await enqueueEvent("selection", {
      thread_id: threadId,
      source_site: sourceSite,
      source_url: tab?.url ?? null,
      selected_text: selectedText,
      selection_hash: await sha256Hex(selectedText),
    });
  })().catch((error) => {
    if (shouldCaptureException(error)) {
      Sentry.captureException(error);
    }
  });
});

browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "flush-queue") {
    void flushQueue();
  }
});

function normalizeExternalOrigin(rawOrigin: string): string | null {
  try {
    return new URL(rawOrigin).origin;
  } catch {
    return null;
  }
}

function getAllowedExternalOrigins(): string[] {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const configured = (env?.VITE_AUTH_CALLBACK_ORIGIN ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const defaults = ["https://email-verification-vercel.vercel.app", "http://localhost:3000", "http://127.0.0.1:3000", "https://localhost:3000"];
  const merged = Array.from(new Set([...defaults, ...configured]));
  return merged.map((origin) => normalizeExternalOrigin(origin)).filter((origin): origin is string => Boolean(origin));
}

browser.runtime.onMessageExternal.addListener(async (message: unknown, sender) => {
  const allowedOrigins = getAllowedExternalOrigins();
  if (allowedOrigins.length > 0) {
    const senderOrigin = sender.url ? normalizeExternalOrigin(sender.url) : null;
    if (!senderOrigin || !allowedOrigins.includes(senderOrigin)) {
      return { ok: false, error: "Origin not allowed" };
    }
  }

  if (!message || typeof message !== "object") {
    return { ok: false, error: "Invalid message" };
  }

  const payload = message as { type?: string; code?: string };
  if (payload.type !== "auth/email-verification" || !payload.code) {
    return { ok: false, error: "Invalid auth callback message" };
  }

  try {
    const result = await completeEmailVerification(payload.code);
    return { ok: true, result, state: await buildState() };
  } catch (error) {
    const messageText = error instanceof Error ? error.message : "Unknown background error";
    return { ok: false, error: messageText };
  }
});

browser.runtime.onMessage.addListener(async (message: MessageRequest): Promise<MessageResponse> => {
  try {
    switch (message.type) {
      case "state/get":
        return { ok: true, state: await buildState() };
      case "settings/save":
        return { ok: true, state: await saveApiSettings(message.apiBaseUrl) };
      case "auth/register":
        return {
          ok: true,
          result: await signUp(message.email, message.password),
          state: await buildState(),
          text: "Check your email to confirm your account.",
        };
      case "auth/login":
        return { ok: true, result: await signInWithPassword(message.email, message.password), state: await buildState(), text: "Logged in." };
      case "auth/google":
        return { ok: true, result: await signInWithGoogle(), state: await buildState(), text: "Logged in with Google." };
      case "auth/logout":
        await logout();
        return { ok: true, state: await buildState() };
      case "threads/list":
        return { ok: true, threads: await listThreads() };
      case "threads/create":
        return { ok: true, result: await createThread(message.title, message.description, message.color), state: await buildState() };
      case "threads/select":
        return { ok: true, state: await selectThread(message.threadId) };
      case "dashboard/open":
        await openDashboardPage();
        return { ok: true };
      case "memory/create":
        return { ok: true, result: await createManualMemory(message.threadId, message.title, message.content), state: await buildState() };
      case "capture/turn":
        return { ok: true, result: await enqueueEvent("turn", message.payload), state: await buildState() };
      case "capture/selection":
        return { ok: true, result: await enqueueEvent("selection", message.payload), state: await buildState() };
      case "queue/flush":
        return { ok: true, result: await flushQueue(), state: await buildState() };
      case "memories/search":
        return { ok: true, result: await searchMemories(message.query, message.threadId ?? null, message.memoryType ?? null) };
      case "thread/context":
        return { ok: true, result: await getThreadContext(message.threadId) };
        case "thread/summary":
        return { ok: true, result: await getThreadSummary(message.threadId) };
      case "thread/memories":
        return { ok: true, result: await getThreadMemories(message.threadId, message.cursor ?? null, message.limit ?? 10) };
      case "selection/current":
      case "insertion/insert":
        return { ok: false, error: "Message must be handled by the content script" };
      default:
        return { ok: false, error: "Unknown message type" };
    }
  } catch (error) {
    if (shouldCaptureException(error)) {
      Sentry.captureException(error);
    }
    const messageText = error instanceof Error ? error.message : "Unknown background error";
    return { ok: false, error: messageText };
  }
});
