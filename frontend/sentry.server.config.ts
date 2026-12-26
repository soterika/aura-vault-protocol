/**
 * Sentry server-side configuration (Node.js runtime).
 * Captures SSR errors and API route errors.
 */
import * as Sentry from "@sentry/nextjs";
import { scrubSentryBreadcrumb, scrubSentryEvent, scrubSentrySpan, sentryPrivacyOptions } from "./src/lib/sentryPrivacy";

const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: process.env.NODE_ENV ?? "production",
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,

    ...sentryPrivacyOptions,
    beforeBreadcrumb(breadcrumb) { return scrubSentryBreadcrumb(breadcrumb); },
    beforeSend(event) { return scrubSentryEvent(event); },
    beforeSendSpan(span) { return scrubSentrySpan(span); },
  });
}
