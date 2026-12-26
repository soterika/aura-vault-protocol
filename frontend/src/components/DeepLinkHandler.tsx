"use client";

/**
 * DeepLinkHandler — Issue #262
 *
 * Thin client wrapper that:
 *  1. Reads and validates ?action / ?amount query params via useDeepLink()
 *  2. Passes them as props to VaultDashboard (which forwards to VaultActions)
 *  3. Removes the params from the canonical URL after the modal is dismissed
 *     (replaceState — no history entry added, no server round-trip)
 *
 * Must be wrapped in <Suspense> by the caller because useSearchParams()
 * opts the component into client-side rendering and suspends during SSR
 * prerendering in Next.js App Router.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  extractLocaleFromPath,
  useDeepLink,
  type DeepLinkAction,
} from "@/lib/useDeepLink";
import { useWalletStore } from "@/lib/walletStore";
import VaultDashboard from "@/components/VaultDashboard";

interface PendingIntent {
  action: DeepLinkAction;
  amount: string | null;
  expectedNetwork: string | null;
}

const SUPPORTED_VAULT_ROUTE_RE = /^(\/|\/vault(\/[^/]+)?|\/dashboard)$/;

export function isSupportedVaultRoute(pathname: string | null | undefined): boolean {
  if (!pathname || !pathname.startsWith("/") || pathname.startsWith("//")) {
    return false;
  }
  const pathOnly = pathname.split(/[?#]/)[0];
  const locale = extractLocaleFromPath(pathOnly);
  const withoutLocale = locale
    ? pathOnly.replace(new RegExp(`^/${locale}(?=/|$)`, "i"), "") || "/"
    : pathOnly;
  return SUPPORTED_VAULT_ROUTE_RE.test(withoutLocale);
}

function networksMatch(expected: string | null, actual: string | null): boolean {
  if (!expected) return true;
  if (!actual) return false;
  return expected.trim().toLowerCase() === actual.trim().toLowerCase();
}

export default function DeepLinkHandler() {
  const router = useRouter();
  const pathname = usePathname();
  const { action, amount, preservedParams } = useDeepLink();
  const { connected, network, loading, error } = useWalletStore();

  const supportedRoute = isSupportedVaultRoute(pathname);
  const expectedNetwork = preservedParams.network ?? null;

  const [pendingIntent, setPendingIntent] = useState<PendingIntent | null>(() =>
    supportedRoute && action ? { action, amount, expectedNetwork } : null
  );
  const [activeIntent, setActiveIntent] = useState<PendingIntent | null>(null);
  const consumedRef = useRef(false);
  const wasLoadingRef = useRef(false);

  // Retain validated intent only on supported vault routes while not yet consumed.
  useEffect(() => {
    if (consumedRef.current) return;
    if (supportedRoute && action) {
      setPendingIntent({ action, amount, expectedNetwork });
    } else {
      setPendingIntent(null);
    }
  }, [supportedRoute, action, amount, expectedNetwork]);

  // Clear pending intent if wallet connection is cancelled or errors out.
  useEffect(() => {
    if (error || (wasLoadingRef.current && !loading && !connected)) {
      setPendingIntent(null);
      setActiveIntent(null);
    }
    wasLoadingRef.current = loading;
  }, [loading, connected, error]);

  // Consume the intent once after a matching network connects.
  useEffect(() => {
    if (consumedRef.current || !pendingIntent || !connected) return;
    if (!networksMatch(pendingIntent.expectedNetwork, network)) return;

    consumedRef.current = true;
    setActiveIntent(pendingIntent);
    setPendingIntent(null);
  }, [connected, network, pendingIntent]);

  /**
   * Called by VaultActions once the deep-link modal has been closed.
   * Strips `action` and `amount` from the URL while preserving locale path
   * and any other valid query parameters (e.g. referral, network, tab).
   *
   * Uses router.replace() — Next.js App Router equivalent of
   * history.replaceState — so no new history entry is created.
   */
  const handleDeepLinkHandled = useCallback(() => {
    consumedRef.current = true;
    setPendingIntent(null);
    setActiveIntent(null);

    if (typeof window === "undefined") return;

    const url = new URL(window.location.href);
    url.searchParams.delete("action");
    url.searchParams.delete("amount");

    // router.replace keeps the existing scroll position and avoids a
    // server fetch since we're just dropping params from the same path.
    const newSearch = url.searchParams.toString();
    router.replace(url.pathname + (newSearch ? `?${newSearch}` : "") + url.hash, {
      scroll: false,
    });
  }, [router]);

  return (
    <VaultDashboard
      initialAction={activeIntent?.action ?? null}
      initialAmount={activeIntent?.amount ?? null}
      onDeepLinkHandled={handleDeepLinkHandled}
    />
  );
}
