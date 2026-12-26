import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { ErrorEvent, SpanJSON } from "@sentry/nextjs";
import { scrubSentryBreadcrumb, scrubSentryEvent, scrubSentrySpan, sentryPrivacyOptions } from "../sentryPrivacy";

describe("Sentry privacy options", () => {
  it("disables automatic request and response body and query collection", () => {
    expect(sentryPrivacyOptions.dataCollection.httpBodies).toEqual([]);
    expect(sentryPrivacyOptions.dataCollection.urlQueryParams).toBe(false);
  });

  it("removes request bodies and query parameters while retaining safe diagnostics", () => {
    const event: ErrorEvent = {
      message: "request failed with secretKey=secret-value",
      request: {
        url: "https://api.example.test/vault?token=query-secret&safe=kept",
        query_string: "token=query-secret",
        data: { password: "body-secret", operation: "deposit" },
      },
      breadcrumbs: [{
        message: "request seed=seed-secret",
        data: { url: "https://api.example.test/path?auth=query-secret", action: "deposit", privateKey: "key-secret" },
      }],
    };

    const safe = scrubSentryEvent(event);
    expect(safe.request?.data).toBeUndefined();
    expect(safe.request?.query_string).toBeUndefined();
    expect(safe.request?.url).toBe("https://api.example.test/vault");
    expect(safe.message).not.toContain("secret-value");
    expect(JSON.stringify(safe)).not.toMatch(/body-secret|query-secret|key-secret|seed-secret/);
    expect(JSON.stringify(safe)).toContain("deposit");
  });

  it("sanitizes breadcrumbs and transaction span attributes", () => {
    const breadcrumb = scrubSentryBreadcrumb({
      message: "privateKey=secret-value",
      data: { url: "/api/transaction?token=query-secret", privateKey: "key-secret", action: "withdraw" },
    });
    const span = scrubSentrySpan({
      name: "POST /api/transaction",
      attributes: {
        "http.url": "https://api.example.test/tx?token=query-secret",
        "url.query": "token=query-secret",
        "request.body": "body-secret",
        "vault.action": "withdraw",
      },
    } as SpanJSON);

    expect(JSON.stringify(breadcrumb)).not.toMatch(/secret-value|query-secret|key-secret/);
    expect(JSON.stringify(span)).not.toMatch(/body-secret|query-secret/);
    expect(span.attributes?.["http.url"]).toBe("https://api.example.test/tx");
    expect(span.attributes?.["vault.action"]).toBe("withdraw");
  });

  it("uses the shared privacy policy in every runtime initialization path", () => {
    for (const file of ["sentry.client.config.ts", "sentry.server.config.ts", "sentry.edge.config.ts", "src/lib/sentry.ts"]) {
      const source = readFileSync(resolve(process.cwd(), file), "utf8");
      expect(source, file).toContain("...sentryPrivacyOptions");
      expect(source, file).toContain("beforeBreadcrumb");
      expect(source, file).toContain("beforeSend(event)");
      expect(source, file).toContain("beforeSendSpan");
    }
    const instrumentation = readFileSync(resolve(process.cwd(), "instrumentation.ts"), "utf8");
    expect(instrumentation).toContain("./sentry.server.config");
    expect(instrumentation).toContain("./sentry.edge.config");
    const nextConfig = readFileSync(resolve(process.cwd(), "next.config.ts"), "utf8");
    expect(nextConfig).toContain("@sentry/nextjs/config");
    expect(nextConfig).toContain("withSentryConfig");
  });
});
