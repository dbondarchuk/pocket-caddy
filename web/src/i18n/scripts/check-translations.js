#!/usr/bin/env node
/**
 * Compare locale JSON files against English (base).
 * Adapted from hacado packages/i18n/scripts/check-translations.js for
 * pocket-caddy's flat locales/en.json + locales/uk.json layout.
 *
 * Usage:
 *   node scripts/check-translations.js
 *   node scripts/check-translations.js --fix
 *   node scripts/check-translations.js --fix --provider=mymemory
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const I18N_DIR = path.join(__dirname, "..");
const LOCALES_DIR = path.join(I18N_DIR, "locales");
const BASE_LOCALE = "en";
const CONFIG_FILE = path.join(I18N_DIR, ".i18n-check.json");
const TRANSLATE_SCRIPT = path.join(
  __dirname,
  "translate-missing-locale-keys.js",
);

/** @type {{ failOnMissing: boolean, failOnExtra: boolean, failOnErrors: boolean, ignoreExtraKeys: string[], ignoreMissingKeys: string[] }} */
let config = {
  failOnMissing: true,
  failOnExtra: true,
  failOnErrors: true,
  ignoreExtraKeys: [],
  ignoreMissingKeys: [],
};

const cliOptions = {
  fix: false,
  provider: "google",
};

try {
  if (fs.existsSync(CONFIG_FILE)) {
    config = { ...config, ...JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")) };
  }
} catch (error) {
  console.warn(
    "Warning: Could not load .i18n-check.json:",
    error instanceof Error ? error.message : error,
  );
}

function getAllKeys(obj, prefix = "") {
  const keys = new Set();

  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const k of getAllKeys(value, fullKey)) keys.add(k);
    } else {
      keys.add(fullKey);
    }
  }

  return keys;
}

function hasKey(obj, keyPath) {
  const keys = keyPath.split(".");
  let current = obj;
  for (const key of keys) {
    if (current && typeof current === "object" && key in current) {
      current = current[key];
    } else {
      return false;
    }
  }

  return true;
}

function getLocales() {
  if (!fs.existsSync(LOCALES_DIR)) {
    throw new Error(`Locales directory not found: ${LOCALES_DIR}`);
  }

  return fs
    .readdirSync(LOCALES_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""))
    .sort();
}

function localePath(locale) {
  return path.join(LOCALES_DIR, `${locale}.json`);
}

function loadLocale(locale) {
  const filePath = localePath(locale);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Locale file not found: ${filePath}`);
  }

  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJsonFile(filePath, content) {
  fs.writeFileSync(filePath, `${JSON.stringify(content, null, 2)}\n`, "utf8");
}

function removeKeyByPath(obj, keyPath) {
  const parts = String(keyPath).split(".");
  const stack = [];
  let current = obj;

  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!current || typeof current !== "object" || !(key in current)) {
      return false;
    }

    stack.push([current, key]);
    current = current[key];
  }

  const leaf = parts[parts.length - 1];
  if (!current || typeof current !== "object" || !(leaf in current)) {
    return false;
  }

  delete current[leaf];

  for (let i = stack.length - 1; i >= 0; i--) {
    const [parent, key] = stack[i];
    const value = parent[key];
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).length === 0
    ) {
      delete parent[key];
    } else {
      break;
    }
  }

  return true;
}

function checkTranslations() {
  const locales = getLocales();
  if (!locales.includes(BASE_LOCALE)) {
    throw new Error(`Base locale '${BASE_LOCALE}' not found in ${LOCALES_DIR}`);
  }

  const report = {
    missing: {},
    extra: {},
    totalMissing: 0,
    totalExtra: 0,
    errors: [],
  };

  const baseContent = loadLocale(BASE_LOCALE);
  const baseKeys = getAllKeys(baseContent);

  for (const locale of locales) {
    if (locale === BASE_LOCALE) continue;

    report.missing[locale] = [];
    report.extra[locale] = [];

    try {
      if (!fs.existsSync(localePath(locale))) {
        report.missing[locale].push("FILE_MISSING");
        report.totalMissing++;
        continue;
      }

      const localeContent = loadLocale(locale);
      const localeKeys = getAllKeys(localeContent);

      for (const key of baseKeys) {
        if (
          !hasKey(localeContent, key) &&
          !config.ignoreMissingKeys.includes(key)
        ) {
          report.missing[locale].push(key);
          report.totalMissing++;
        }
      }

      for (const key of localeKeys) {
        if (
          !hasKey(baseContent, key) &&
          !config.ignoreExtraKeys.includes(key)
        ) {
          report.extra[locale].push(key);
          report.totalExtra++;
        }
      }
    } catch (error) {
      report.errors.push(
        `Error processing ${locale}: ${error instanceof Error ? error.message : error}`,
      );
    }
  }

  return report;
}

function printReport(report) {
  console.log("\n🔍 Translation Check Report");
  console.log("=".repeat(50));

  if (report.errors.length > 0) {
    console.log("\n❌ Errors:");
    report.errors.forEach((error) => console.log(`  ${error}`));
  }

  if (report.totalMissing > 0) {
    console.log(`\n❌ Missing translations: ${report.totalMissing}`);
    console.log("-".repeat(30));
    for (const [locale, keys] of Object.entries(report.missing)) {
      if (!keys.length) continue;

      console.log(`\n${locale.toUpperCase()}:`);
      for (const key of keys) {
        if (key === "FILE_MISSING") {
          console.log(`  ❌ File missing entirely`);
        } else {
          console.log(`  ❌ Missing key: ${key}`);
        }
      }
    }
  }

  if (report.totalExtra > 0) {
    console.log(`\n⚠️ Extra translations: ${report.totalExtra}`);
    console.log("-".repeat(30));
    for (const [locale, keys] of Object.entries(report.extra)) {
      if (!keys.length) continue;

      console.log(`\n${locale.toUpperCase()}:`);
      for (const key of keys) {
        console.log(`  ⚠️ Extra key: ${key}`);
      }
    }
  }

  if (
    report.totalMissing === 0 &&
    report.totalExtra === 0 &&
    report.errors.length === 0
  ) {
    console.log("\n✅ All translations are complete and consistent!");
  }

  console.log(`\n${"=".repeat(50)}`);
}

function cleanupExtras(report) {
  let changed = 0;

  for (const [locale, keys] of Object.entries(report.extra || {})) {
    if (!Array.isArray(keys) || keys.length === 0) continue;

    const filePath = localePath(locale);
    if (!fs.existsSync(filePath)) continue;

    let localeContent;
    try {
      localeContent = loadLocale(locale);
    } catch {
      continue;
    }

    let fileChanged = false;
    for (const keyPath of keys) {
      if (removeKeyByPath(localeContent, keyPath)) {
        fileChanged = true;
        changed++;
        console.log(`🧹 Removed extra key: ${locale} -> ${keyPath}`);
      }
    }

    if (fileChanged) writeJsonFile(filePath, localeContent);
  }

  return { changed };
}

function applyFixes(report) {
  const cleanupResult = cleanupExtras(report);
  const localesToFix = Object.entries(report.missing || {})
    .filter(([, keys]) => Array.isArray(keys) && keys.length > 0)
    .map(([locale]) => locale);

  if (localesToFix.length === 0) {
    if (cleanupResult.changed === 0) {
      console.log("\n🛠️ --fix: no missing or extra translations to fix.");
    } else {
      console.log(
        `\n🛠️ --fix: cleaned ${cleanupResult.changed} extra item(s); no missing translations to translate.`,
      );
    }

    return { attempted: 0, failed: 0, changed: cleanupResult.changed };
  }

  console.log(
    `\n🛠️ --fix: translating missing keys for ${localesToFix.length} locale(s)...`,
  );

  let attempted = 0;
  let failed = 0;

  for (const locale of localesToFix) {
    attempted++;
    console.log(`\n➡️ Fixing ${locale}.json using ${cliOptions.provider}...`);

    const result = spawnSync(
      process.execPath,
      [TRANSLATE_SCRIPT, locale, `--provider=${cliOptions.provider}`],
      { stdio: "inherit" },
    );

    if (result.status !== 0) {
      failed++;
      console.log(`❌ Fix failed for ${locale}`);
    } else {
      console.log(`✅ Fixed ${locale}`);
    }
  }

  return {
    attempted,
    failed,
    changed: cleanupResult.changed + attempted - failed,
  };
}

function parseCli() {
  for (const arg of process.argv.slice(2)) {
    if (arg === "--no-fail-on-extra") config.failOnExtra = false;
    else if (arg === "--fail-on-extra") config.failOnExtra = true;
    else if (arg === "--no-fail-on-missing") config.failOnMissing = false;
    else if (arg === "--fail-on-missing") config.failOnMissing = true;
    else if (arg === "--fix") cliOptions.fix = true;
    else if (arg.startsWith("--provider=")) {
      const provider = arg.slice("--provider=".length).trim();
      if (!["google", "mymemory"].includes(provider)) {
        console.error(
          `❌ Invalid provider "${provider}". Use --provider=google or --provider=mymemory.`,
        );

        process.exit(1);
      }

      cliOptions.provider = provider;
    } else if (arg === "--help" || arg === "-h") {
      console.log(`
Usage: npm run check-translations -w web -- [options]

Options:
  --no-fail-on-extra     Don't fail if extra keys are found
  --fail-on-extra        Fail if extra keys are found (default)
  --no-fail-on-missing   Don't fail if missing keys are found
  --fail-on-missing      Fail if missing keys are found (default)
  --fix                 Remove extras + machine-translate missing keys, then re-check
  --provider=google|mymemory   Provider for --fix (default: google)
  --help, -h             Show this help
`);

      process.exit(0);
    }
  }
}

function main() {
  parseCli();

  try {
    console.log("🔍 Checking translations...");
    let report = checkTranslations();
    printReport(report);

    if (cliOptions.fix) {
      const fixResult = applyFixes(report);
      if (fixResult.attempted > 0 || fixResult.changed > 0) {
        console.log("\n🔁 Re-checking translations after --fix...");
        report = checkTranslations();
        printReport(report);
      }

      if (fixResult.failed > 0) {
        console.log(`\n⚠️ ${fixResult.failed} fix target(s) failed.`);
      }
    }

    let shouldFail = false;
    if (config.failOnMissing && report.totalMissing > 0) shouldFail = true;
    if (config.failOnExtra && report.totalExtra > 0) shouldFail = true;
    if (config.failOnErrors && report.errors.length > 0) shouldFail = true;

    if (shouldFail) {
      console.log("\n❌ Translation check failed!");
      process.exit(1);
    }

    console.log("\n✅ Translation check passed!");
    process.exit(0);
  } catch (error) {
    console.error(
      "❌ Translation check failed with error:",
      error instanceof Error ? error.message : error,
    );

    process.exit(1);
  }
}

main();
