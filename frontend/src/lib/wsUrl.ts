/**
 * Derive the WebSocket URL for vault updates.
 *
 * Uses `NEXT_PUBLIC_WS_URL` when configured, otherwise selects `wss://`
 * when `window.location.protocol === "https:"` and `ws://` otherwise.
 */
export function getVaultWsUrl(): string | null {
  if (typeof window === "undefined") return null;

  const configured =
    typeof process !== "undefined" ? process.env.NEXT_PUBLIC_WS_URL : undefined;
  if (configured) {
    return configured;
  }

  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/api/ws/vault`;
}
