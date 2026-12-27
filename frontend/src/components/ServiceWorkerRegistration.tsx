/**
 * ServiceWorkerRegistration — Issue #284 (PWA)
 *
 * Client-side component that registers the service worker and handles the
 * browser's beforeinstallprompt event to show a custom install button.
 *
 * Rendered once inside the root layout so it fires on every page.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface ServiceWorkerRegistrationProps {
  /** When true (e.g. wallet signing or tx submission in progress), defer SW activation and hide the update prompt until settled/cancelled. */
  isSigning?: boolean;
}

export function getReleaseVersion(): string {
  return (
    process.env.NEXT_PUBLIC_RELEASE_VERSION ||
    process.env.NEXT_PUBLIC_APP_VERSION ||
    "v1"
  );
}

export function buildServiceWorkerUrl(
  releaseVersion: string = getReleaseVersion()
): string {
  return `/sw.js?v=${encodeURIComponent(releaseVersion)}`;
}

export async function registerServiceWorker(
  swContainer: Pick<ServiceWorkerContainer, "register" | "controller">,
  releaseVersion: string = getReleaseVersion()
): Promise<ServiceWorkerRegistration> {
  const swUrl = buildServiceWorkerUrl(releaseVersion);
  const registration = await swContainer.register(swUrl, { scope: "/" });

  if (typeof registration.addEventListener === "function") {
    registration.addEventListener("updatefound", () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed" && swContainer.controller) {
          console.debug(
            "[PWA] New release service worker installed",
            releaseVersion
          );
        }
      });
    });
  }

  return registration;
}

export function ServiceWorkerRegistration({
  isSigning = false,
}: ServiceWorkerRegistrationProps = {}) {
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(
    null
  );
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [eventSigning, setEventSigning] = useState(false);
  const shouldReloadRef = useRef(false);

  const signingActive = isSigning || eventSigning;

  useEffect(() => {
    let mounted = true;
    let activeRegistration: globalThis.ServiceWorkerRegistration | null = null;
    let installingWorker: ServiceWorker | null = null;

    const handleStateChange = () => {
      if (
        mounted &&
        installingWorker?.state === "installed" &&
        navigator.serviceWorker?.controller
      ) {
        setWaitingWorker(activeRegistration?.waiting ?? installingWorker);
        setUpdateDismissed(false);
      }
    };

    const handleUpdateFound = () => {
      if (!activeRegistration) return;
      if (installingWorker && typeof installingWorker.removeEventListener === "function") {
        installingWorker.removeEventListener("statechange", handleStateChange);
      }
      installingWorker = activeRegistration.installing;
      if (installingWorker && typeof installingWorker.addEventListener === "function") {
        installingWorker.addEventListener("statechange", handleStateChange);
      }
    };

    const handleControllerChange = () => {
      if (shouldReloadRef.current) {
        shouldReloadRef.current = false;
        window.location.reload();
      }
    };

    // Register the service worker scoped to the current release version
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      const sw = navigator.serviceWorker;
      if (typeof sw.addEventListener === "function") {
        sw.addEventListener("controllerchange", handleControllerChange);
      }

      registerServiceWorker(sw)
        .then((registration) => {
          if (!mounted) return;
          activeRegistration = registration;
          console.debug("[PWA] Service worker registered", registration.scope);

          if (registration.waiting && sw.controller) {
            setWaitingWorker(registration.waiting);
            setUpdateDismissed(false);
          }

          if (typeof registration.addEventListener === "function") {
            registration.addEventListener("updatefound", handleUpdateFound);
          }
        })
        .catch((err) => {
          console.error("[PWA] Service worker registration failed", err);
        });
    }

    // Capture the install prompt so we can show our own button
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    const handleInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };

    const handleSigningStart = () => setEventSigning(true);
    const handleSigningEnd = () => setEventSigning(false);

    window.addEventListener("beforeinstallprompt", handler);
    window.addEventListener("appinstalled", handleInstalled);
    window.addEventListener("aura:signing-start", handleSigningStart);
    window.addEventListener("aura:signing-end", handleSigningEnd);

    return () => {
      mounted = false;
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", handleInstalled);
      window.removeEventListener("aura:signing-start", handleSigningStart);
      window.removeEventListener("aura:signing-end", handleSigningEnd);

      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        const sw = navigator.serviceWorker;
        if (typeof sw.removeEventListener === "function") {
          sw.removeEventListener("controllerchange", handleControllerChange);
        }
      }
      if (
        activeRegistration &&
        typeof activeRegistration.removeEventListener === "function"
      ) {
        activeRegistration.removeEventListener("updatefound", handleUpdateFound);
      }
      if (
        installingWorker &&
        typeof installingWorker.removeEventListener === "function"
      ) {
        installingWorker.removeEventListener("statechange", handleStateChange);
      }
    };
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setInstalled(true);
    }
    setInstallPrompt(null);
  };

  const handleUpdate = useCallback(() => {
    if (!waitingWorker || signingActive) return;
    shouldReloadRef.current = true;
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
  }, [waitingWorker, signingActive]);

  const showUpdatePrompt = Boolean(waitingWorker) && !signingActive && !updateDismissed;
  const showInstallPrompt = Boolean(installPrompt) && !installed;

  if (!showUpdatePrompt && !showInstallPrompt) return null;

  return (
    <>
      {showUpdatePrompt && (
        <div
          role="status"
          aria-label="App update available"
          className="fixed bottom-4 right-4 z-40 flex max-w-xs items-start gap-3 rounded-xl border border-indigo-500/30 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 shadow-xl dark:bg-zinc-800"
        >
          <div className="flex-1">
            <p className="font-semibold">Update available</p>
            <p className="mt-0.5 text-xs text-zinc-400">
              A new version of Aura Vault is ready.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-1">
            <button
              onClick={handleUpdate}
              className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-semibold hover:bg-indigo-500"
            >
              Update
            </button>
            <button
              onClick={() => setUpdateDismissed(true)}
              aria-label="Dismiss update prompt"
              className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-200"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {showInstallPrompt && (
        <div
          role="complementary"
          aria-label="Install app"
          className="fixed bottom-4 left-4 z-40 flex max-w-xs items-start gap-3 rounded-xl border border-indigo-500/30 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 shadow-xl dark:bg-zinc-800"
        >
          <div className="flex-1">
            <p className="font-semibold">Install Aura Vault</p>
            <p className="mt-0.5 text-xs text-zinc-400">
              Add to your home screen for offline access.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-1">
            <button
              onClick={handleInstall}
              className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-semibold hover:bg-indigo-500"
            >
              Install
            </button>
            <button
              onClick={() => setInstallPrompt(null)}
              aria-label="Dismiss install prompt"
              className="rounded-md px-3 py-1 text-xs text-zinc-400 hover:text-zinc-200"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </>
  );
}
