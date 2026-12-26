import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import ar from "../../locales/ar.json";
import de from "../../locales/de.json";
import en from "../../locales/en.json";
import es from "../../locales/es.json";
import fr from "../../locales/fr.json";
import zh from "../../locales/zh.json";
import { routing } from "../../i18n/routing";

const locales = { ar, de, en, es, fr, zh };

describe("localized metadata", () => {
  it("provides translated titles and descriptions for every supported locale", () => {
    expect(Object.keys(locales).sort()).toEqual([...routing.locales].sort());
    for (const [locale, messages] of Object.entries(locales)) {
      expect(messages.meta.title, `${locale} title`).toBeTruthy();
      expect(messages.meta.description, `${locale} description`).toBeTruthy();
    }
  });

  it("uses the existing lowercase meta namespace in the locale layout", () => {
    const layout = readFileSync(resolve(process.cwd(), "src/app/[locale]/layout.tsx"), "utf8");
    expect(layout).toContain('namespace: "meta"');
    expect(layout).not.toContain('namespace: "Metadata"');
  });
});
