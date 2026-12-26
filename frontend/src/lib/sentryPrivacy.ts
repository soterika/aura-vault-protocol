import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";

const SENSITIVE_KEY_WORDS = new Set([
  "auth", "authorization", "token", "secret", "private", "mnemonic", "seed",
  "password", "credential", "cookie", "key", "query", "body", "jwt", "bearer",
  "session", "sid", "csrf", "xsrf", "passphrase",
]);
const SECRET_PATTERNS = [
  /S[A-Z2-7]{55}/g,
  /(?:0x)?[0-9a-fA-F]{64}/g,
  /(?:seed|mnemonic|private[_\s-]?key|secret[_\s-]?key)\s*[:=]\s*["']?[^\s"']+/gi,
];

function scrubString(value: string): string {
  let result = value;
  result = result.replace(/https?:\/\/[^\s"'<>]+/gi, scrubUrl);
  result = result.replace(/(?:^|\s)(\/[\w./-]+\?[^\s"'<>]+)/g, (match, url: string) => match.replace(url, scrubUrl(url)));
  for (const pattern of SECRET_PATTERNS) result = result.replace(pattern, "[REDACTED]");
  return result;
}

function isUrlField(key: string): boolean {
  return /(?:^|\.)(?:url|uri)(?:\.(?:full|original))?$|(?:http\.)?target$/i.test(key);
}

function scrubUrl(value: string): string {
  try {
    const url = new URL(value, "https://privacy.invalid");
    url.search = "";
    url.hash = "";
    return value.startsWith("/") ? `${url.pathname}` : url.toString();
  } catch {
    return value.split(/[?#]/, 1)[0];
  }
}

function isSensitiveKey(key: string): boolean {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/);
  return words.some((word) => SENSITIVE_KEY_WORDS.has(word));
}

function scrubValue(value: unknown): unknown {
  if (typeof value === "string") return scrubString(value);
  if (Array.isArray(value)) return value.map(scrubValue);
  if (typeof value !== "object" || value === null) return value;

  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (isSensitiveKey(key)) continue;
    result[key] = isUrlField(key) && typeof child === "string"
      ? scrubUrl(child)
      : scrubValue(child);
  }
  return result;
}

export function scrubSentryBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  const next = { ...breadcrumb };
  if (next.message) next.message = scrubString(next.message);
  if (next.data) next.data = scrubValue(next.data) as Breadcrumb["data"];
  if (typeof next.category === "string") next.category = scrubString(next.category);
  return next;
}

export function scrubSentryEvent(event: ErrorEvent): ErrorEvent {
  if (event.message) event.message = scrubString(event.message);
  if (event.transaction) event.transaction = scrubString(event.transaction);
  if (event.logentry?.message) event.logentry.message = scrubString(event.logentry.message);
  if (event.exception?.values) {
    for (const exception of event.exception.values) {
      if (exception.value) exception.value = scrubString(exception.value);
    }
  }
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(scrubSentryBreadcrumb);
  if (event.extra) event.extra = scrubValue(event.extra) as ErrorEvent["extra"];
  if (event.contexts) event.contexts = scrubValue(event.contexts) as ErrorEvent["contexts"];
  if (event.request) {
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.url) event.request.url = scrubUrl(event.request.url);
  }
  return event;
}

export function scrubSentrySpan<T>(span: T): T {
  const spanRecord = span as T & {
    attributes?: Record<string, unknown>;
    data?: Record<string, unknown>;
    name?: string;
    description?: string;
  };
  if (spanRecord.name) spanRecord.name = scrubString(spanRecord.name);
  if (spanRecord.description) spanRecord.description = scrubString(spanRecord.description);
  if (spanRecord.attributes) {
    spanRecord.attributes = Object.fromEntries(
      Object.entries(spanRecord.attributes)
        .filter(([key]) => !isSensitiveKey(key))
        .map(([key, value]) => [
          key,
          isUrlField(key) && typeof value === "string"
            ? scrubUrl(value)
            : typeof value === "string" ? scrubString(value) : value,
        ]),
    );
  }
  if (spanRecord.data) spanRecord.data = scrubValue(spanRecord.data) as Record<string, unknown>;
  return span;
}

export const sentryPrivacyOptions = {
  dataCollection: {
    httpBodies: [],
    urlQueryParams: false,
  },
};
