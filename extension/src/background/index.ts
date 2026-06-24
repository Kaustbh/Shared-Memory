import * as Sentry from "@sentry/browser";
import { browser } from "../shared/browser";
import type { MessageRequest, MessageResponse } from "../shared/messages";
import { buildState, createThread, enqueueEvent, flushQueue, getThreadMemories, getThreadSummary, listThreads, login, logout, register, saveApiSettings, searchMemories, selectThread } from "./api";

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

browser.runtime.onInstalled.addListener(() => {
  browser.alarms.create("flush-queue", { periodInMinutes: 1 });
});

browser.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "flush-queue") {
    void flushQueue();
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
        return { ok: true, tokenPair: await register(message.email, message.password), state: await buildState() };
      case "auth/login":
        return { ok: true, tokenPair: await login(message.email, message.password), state: await buildState() };
      case "auth/logout":
        await logout();
        return { ok: true, state: await buildState() };
      case "threads/list":
        return { ok: true, threads: await listThreads() };
      case "threads/create":
        return { ok: true, result: await createThread(message.title, message.description), state: await buildState() };
      case "threads/select":
        return { ok: true, state: await selectThread(message.threadId) };
      case "capture/turn":
        return { ok: true, result: await enqueueEvent("turn", message.payload), state: await buildState() };
      case "capture/selection":
        return { ok: true, result: await enqueueEvent("selection", message.payload), state: await buildState() };
      case "queue/flush":
        return { ok: true, result: await flushQueue(), state: await buildState() };
      case "memories/search":
        return { ok: true, result: await searchMemories(message.query, message.threadId ?? null, message.memoryType ?? null) };
      case "thread/summary":
        return { ok: true, result: await getThreadSummary(message.threadId) };
      case "thread/memories":
        return { ok: true, result: await getThreadMemories(message.threadId) };
      case "permissions/request":
        return { ok: true, result: await browser.permissions.request({ origins: [new URL(message.apiBaseUrl).origin + "/*"] }) };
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
