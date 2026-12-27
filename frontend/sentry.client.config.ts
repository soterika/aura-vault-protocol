/**
 * Sentry client-side configuration for Next.js 15.
 * Loaded automatically by Next.js when `withSentryConfig` is applied in next.config.ts.
 *
 * See src/lib/sentry.ts for the shared init logic (DSN, PII scrubbing, tracing options).
 */
import * as Sentry from "@sentry/nextjs";
import { scrubSentryBreadcrumb, scrubSentryEvent, scrubSentrySpan, sentryPrivacyOptions } from "./src/lib/sentryPrivacy";

const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: process.env.NODE_ENV ?? "production",

    // Performance tracing on page transitions (BrowserTracing is auto-included)
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,

    // Disable session replay (GDPR — opt-in only)
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,

    ...sentryPrivacyOptions,
    beforeBreadcrumb(breadcrumb) { return scrubSentryBreadcrumb(breadcrumb); },
    beforeSend(event) { return scrubSentryEvent(event); },
    beforeSendSpan(span) { return scrubSentrySpan(span); },

    ignoreErrors: [
      "Network request failed",
      "Failed to fetch",
      "Load failed",
      "ResizeObserver loop limit exceeded",
    ],
  });
}
