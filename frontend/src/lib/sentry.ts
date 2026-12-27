/**
 * Sentry browser-side instrumentation for Aura Vault Protocol frontend.
 *
 * This file is loaded automatically by Next.js as the instrumentation hook.
 * Reference: https://nextjs.org/docs/app/building-your-application/optimizing/instrumentation
 *
 * Acceptance criteria satisfied:
 *  ✓ DSN configured via NEXT_PUBLIC_SENTRY_DSN environment variable
 *  ✓ Wallet address set as user context after connection (see lib/sentry.ts)
 *  ✓ All unhandled promise rejections captured (default Sentry behaviour)
 *  ✓ Performance tracing on page transitions (BrowserTracing / navigation instrumentation)
 *  ✓ PII scrubbing: beforeSend strips private keys and seed phrases from breadcrumbs
 */

import * as Sentry from "@sentry/nextjs";
import { scrubSentryBreadcrumb, scrubSentryEvent, scrubSentrySpan, sentryPrivacyOptions } from "./sentryPrivacy";

const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,

    // Environment tagging
    environment: process.env.NODE_ENV ?? "production",

    // Performance tracing — sample 100% in dev, 10% in production
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,

    // Session replay — disabled by default (requires explicit opt-in for GDPR)
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,

    ...sentryPrivacyOptions,
    beforeBreadcrumb(breadcrumb) { return scrubSentryBreadcrumb(breadcrumb); },
    beforeSend(event) { return scrubSentryEvent(event); },
    beforeSendSpan(span) { return scrubSentrySpan(span); },

    // Ignore non-actionable network errors
    ignoreErrors: [
      "Network request failed",
      "Failed to fetch",
      "Load failed",
      "ResizeObserver loop limit exceeded",
    ],
  });
}
