#!/usr/bin/env node
/**
 * verify-error-codes.js
 *
 * Validates that docs/error-codes.json is well-formed JSON and asserts
 * 1:1 parity between VaultError (44), FactoryError (8), and
 * MigrationError (7) entries.
 *
 * Usage: node scripts/verify-error-codes.js
 */

const fs = require("fs");
const path = require("path");

const JSON_PATH = path.resolve(__dirname, "../docs/error-codes.json");

let entries;
try {
  const raw = fs.readFileSync(JSON_PATH, "utf8");
  entries = JSON.parse(raw);
  console.log("✓ docs/error-codes.json is valid JSON");
} catch (err) {
  console.error("✗ docs/error-codes.json failed to parse:", err.message);
  process.exit(1);
}

function assertRange(contract, expectedCodes, label) {
  const subset = entries.filter((e) => e.contract === contract);
  const codes = subset.map((e) => e.code).sort((a, b) => a - b);
  const missing = expectedCodes.filter((c) => !codes.includes(c));
  const extra = codes.filter((c) => !expectedCodes.includes(c));

  if (missing.length === 0 && extra.length === 0) {
    console.log(`✓ ${label}: ${codes.length} entries, codes ${codes[0]}–${codes[codes.length - 1]}`);
  } else {
    if (missing.length) console.error(`✗ ${label} missing codes: ${missing.join(", ")}`);
    if (extra.length) console.error(`✗ ${label} unexpected codes: ${extra.join(", ")}`);
    process.exit(1);
  }

  // Check every entry has required fields
  for (const e of subset) {
    for (const field of ["code", "name", "enum_variant", "description", "resolution"]) {
      if (!e[field]) {
        console.error(`✗ ${label} code ${e.code} missing field: ${field}`);
        process.exit(1);
      }
    }
  }
}

const vaultCodes = Array.from({ length: 44 }, (_, i) => i + 1); // 1–44
const factoryCodes = Array.from({ length: 8 }, (_, i) => i + 1); // 1–8
const migrationCodes = Array.from({ length: 7 }, (_, i) => i + 1); // 1–7

assertRange("VaultError", vaultCodes, "VaultError");
assertRange("FactoryError", factoryCodes, "FactoryError");
assertRange("MigrationError", migrationCodes, "MigrationError");

const total = entries.length;
const expected = 44 + 8 + 7;
if (total !== expected) {
  console.error(`✗ Total entry count: expected ${expected}, got ${total}`);
  process.exit(1);
}
console.log(`✓ Total entries: ${total} (44 VaultError + 8 FactoryError + 7 MigrationError)`);
console.log("All checks passed.");
