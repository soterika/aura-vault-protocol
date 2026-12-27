"use client";

import { useEffect, useRef, useState } from "react";

export interface UseVaultEventsOptions {
  apiBaseUrl?: string;
  onEvent?: () => void;
  fallbackPollMs?: number;
  reconnectDelayMs?: number;
}

export interface UseVaultEventsResult {
  isLive: boolean;
}

const STREAM_EVENT_TYPES = [
  "vault_update",
  "deposit",
  "withdraw",
  "harvest",
  "vault_updated",
  "stats",
];

/**
 * Subscribes to GET /api/v1/vault/events via Server-Sent Events (EventSource)
 * and falls back to periodic polling when SSE is unavailable or disconnected.
 */
export function useVaultEvents({
  apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001",
  onEvent,
  fallbackPollMs = 30_000,
  reconnectDelayMs = 5_000,
}: UseVaultEventsOptions = {}): UseVaultEventsResult {
  const [isLive, setIsLive] = useState(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    let isCancelled = false;
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const startPolling = () => {
      if (pollTimer !== null || isCancelled) return;
      pollTimer = setInterval(() => {
        onEventRef.current?.();
      }, fallbackPollMs);
    };

    const stopPolling = () => {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    if (typeof EventSource === "undefined") {
      startPolling();
      return () => {
        isCancelled = true;
        stopPolling();
      };
    }

    const connect = () => {
      if (isCancelled) return;

      es = new EventSource(`${apiBaseUrl}/api/v1/vault/events`);

      es.onopen = () => {
        if (isCancelled) return;
        setIsLive(true);
        stopPolling();
      };

      const handleVaultEvent = () => {
        onEventRef.current?.();
      };

      for (const eventType of STREAM_EVENT_TYPES) {
        es.addEventListener(eventType, handleVaultEvent);
      }
      es.onmessage = handleVaultEvent;

      es.onerror = () => {
        if (isCancelled) return;
        setIsLive(false);
        es?.close();
        es = null;
        startPolling();
        reconnectTimer = setTimeout(connect, reconnectDelayMs);
      };
    };

    connect();

    return () => {
      isCancelled = true;
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
      }
      stopPolling();
      es?.close();
    };
  }, [apiBaseUrl, fallbackPollMs, reconnectDelayMs]);

  return { isLive };
}
