#!/usr/bin/env node
/**
 * Translate missing (or still-English) locale keys from en.json.
 * Adapted from hacado packages/i18n/scripts/translate-missing-locale-keys.js
 *
 * Usage:
 *   node scripts/translate-missing-locale-keys.js uk
 *   node scripts/translate-missing-locale-keys.js uk --provider=mymemory
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { restorePlaceholderTokens } from "./placeholder-tokens.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = path.join(__dirname, "../locales");

const DEFAULT_LANG = "uk";
const DEFAULT_PROVIDER = "google";
const RETRY_WAIT_MS = 5_000;
const MAX_RETRIES = 8;
const MAX_CHUNK = 900;
const GOOGLE_CLIENTS = ["gtx", "dict-chrome-ex", "te", "webapp", "t"];
let googleClientIndex = 0;

const { language, provider } = parseArgs(process.argv.slice(2));

if (!["google", "mymemory"].includes(provider)) {
  console.error(
    `Unsupported provider "${provider}". Use "google" or "mymemory".`,
  );

  process.exit(1);
}

const enPath = path.join(LOCALES_DIR, "en.json");
const localePath = path.join(LOCALES_DIR, `${language}.json`);
const cachePath = path.join(__dirname, `en-${language}.translation-cache.json`);
const cache = loadCache(cachePath);

const english = loadJson(enPath);
const { object: localeObject, created } = loadOrInitializeLocaleObject(
  localePath,
  english,
);

if (created) {
  writeLocale(localePath, localeObject);
}

const tasks = [];
collectTranslationTasks(english, localeObject, [], tasks);

console.log(`Source: ${enPath}`);
console.log(`Target: ${localePath}`);
console.log(`Provider: ${provider}`);
if (created) {
  console.log(
    "Locale file was missing/empty and has been initialized from English structure.",
  );
}

console.log(`Missing or untranslated keys: ${tasks.length}`);

if (tasks.length === 0) {
  console.log("No work needed.");
  process.exit(0);
}

let translatedCount = 0;
for (const task of tasks) {
  const translated = await translateText(task.source, {
    provider,
    language,
    cache,
    cachePath,
  });

  setAtPath(localeObject, task.path, translated);
  writeLocale(localePath, localeObject);

  translatedCount++;
  process.stdout.write(
    `\rTranslated ${translatedCount}/${tasks.length} keys...`,
  );
}

console.log("\nDone.");

function parseArgs(argv) {
  let optionLang;
  let optionProvider = DEFAULT_PROVIDER;
  const positional = [];

  for (const arg of argv) {
    if (arg.startsWith("--provider=")) {
      optionProvider = arg.slice("--provider=".length).trim();
      continue;
    }

    if (arg.startsWith("--lang=")) {
      optionLang = arg.slice("--lang=".length).trim();
      continue;
    }

    if (arg === "--help" || arg === "-h") {
      console.log(
        `Usage: node scripts/translate-missing-locale-keys.js [language] [--provider=google|mymemory]`,
      );

      process.exit(0);
    }

    positional.push(arg);
  }

  return {
    language: optionLang || positional[0] || DEFAULT_LANG,
    provider: optionProvider || DEFAULT_PROVIDER,
  };
}

function loadJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function loadOrInitializeLocaleObject(filePath, englishObject) {
  if (!fs.existsSync(filePath)) {
    return { object: structuredClone(englishObject), created: true };
  }

  const content = fs.readFileSync(filePath, "utf8");
  if (!content.trim()) {
    return { object: structuredClone(englishObject), created: true };
  }

  const data = JSON.parse(content);
  if (
    !data ||
    (typeof data === "object" &&
      !Array.isArray(data) &&
      Object.keys(data).length === 0)
  ) {
    return { object: structuredClone(englishObject), created: true };
  }

  return { object: data, created: false };
}

function writeLocale(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function collectTranslationTasks(enNode, localeNode, currentPath, tasks) {
  if (typeof enNode === "string") {
    const localeValue = localeNode;
    const needsTranslation =
      localeValue === undefined ||
      localeValue === null ||
      localeValue === "" ||
      localeValue === enNode;

    if (needsTranslation) {
      tasks.push({ path: currentPath, source: enNode });
    }

    return;
  }

  if (enNode && typeof enNode === "object" && !Array.isArray(enNode)) {
    const localeObject =
      localeNode && typeof localeNode === "object" && !Array.isArray(localeNode)
        ? localeNode
        : {};

    for (const key of Object.keys(enNode)) {
      collectTranslationTasks(
        enNode[key],
        localeObject[key],
        [...currentPath, key],
        tasks,
      );
    }
  }
}

function setAtPath(obj, keyPath, value) {
  let current = obj;
  for (let i = 0; i < keyPath.length - 1; i++) {
    const key = keyPath[i];
    if (
      !current[key] ||
      typeof current[key] !== "object" ||
      Array.isArray(current[key])
    ) {
      current[key] = {};
    }

    current = current[key];
  }

  current[keyPath[keyPath.length - 1]] = value;
}

function loadCache(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return {};
  }
}

function saveCache(filePath, cacheObject) {
  fs.writeFileSync(
    filePath,
    `${JSON.stringify(cacheObject, null, 2)}\n`,
    "utf8",
  );
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shieldTranslatableTokens(text) {
  const tokens = [];
  const push = (match) => {
    const id = `___PH_${tokens.length}___`;
    tokens.push(match);
    return id;
  };

  let shielded = String(text).replace(
    /<\/?[a-zA-Z][a-zA-Z0-9]*(?:\s[^>]*)?\s*\/?>/g,
    push,
  );

  let previous;
  do {
    previous = shielded;
    shielded = shielded.replace(/\{[^{}]+\}/g, push);
  } while (shielded !== previous);

  return { shielded, tokens };
}

function unshieldTranslatableTokens(text, tokens) {
  let result = String(text);
  let previous;
  do {
    previous = result;
    result = result.replace(/___PH_(\d+)___/g, (_, index) => {
      const token = tokens[Number(index)];
      return token === undefined ? `___PH_${index}___` : token;
    });
  } while (result !== previous);

  return result;
}

function providerLanguageCode(lang) {
  const base = String(lang).split("-")[0];
  return base || lang;
}

async function translateText(text, options) {
  const trimmed = String(text).trim();
  if (!trimmed) return text;

  const targetLang = providerLanguageCode(options.language);
  const cacheKey = `en|${options.language}|${options.provider}|${trimmed}`;
  if (options.cache[cacheKey]) {
    const restored = restorePlaceholderTokens(trimmed, options.cache[cacheKey]);

    if (restored != null) {
      if (restored !== options.cache[cacheKey]) {
        options.cache[cacheKey] = restored;
        saveCache(options.cachePath, options.cache);
      }

      return restored;
    }

    delete options.cache[cacheKey];
    saveCache(options.cachePath, options.cache);
  }

  const { shielded, tokens } = shieldTranslatableTokens(trimmed);

  let translated = "";
  for (let i = 0; i < shielded.length; i += MAX_CHUNK) {
    const chunk = shielded.slice(i, i + MAX_CHUNK);
    const part =
      options.provider === "mymemory"
        ? await fetchFromMyMemory(chunk, targetLang)
        : await fetchFromGoogle(chunk, targetLang);

    translated += part;
    await sleep(options.provider === "mymemory" ? 550 : 150);
  }

  translated = unshieldTranslatableTokens(translated, tokens);
  const restored = restorePlaceholderTokens(trimmed, translated);
  if (restored == null) return translated;

  options.cache[cacheKey] = restored;
  saveCache(options.cachePath, options.cache);
  return restored;
}

function currentGoogleClient() {
  return GOOGLE_CLIENTS[googleClientIndex % GOOGLE_CLIENTS.length];
}

function rotateGoogleClient() {
  googleClientIndex = (googleClientIndex + 1) % GOOGLE_CLIENTS.length;
  return currentGoogleClient();
}

async function fetchFromGoogle(text, language) {
  return retryingFetch(
    () =>
      `https://translate.googleapis.com/translate_a/single?client=${encodeURIComponent(currentGoogleClient())}&sl=en&tl=${encodeURIComponent(language)}&dt=t&q=${encodeURIComponent(text)}`,
    (data) => {
      if (!Array.isArray(data) || !Array.isArray(data[0])) {
        throw new Error("Bad response shape");
      }

      const translated = data[0]
        .map((row) => (Array.isArray(row) ? row[0] : ""))
        .join("");

      if (!translated) throw new Error("Empty translation");

      return translated;
    },
  );
}

async function fetchFromMyMemory(text, language) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|${encodeURIComponent(language)}`;
  return retryingFetch(url, (data) => {
    const translated = data?.responseData?.translatedText;
    if (typeof translated !== "string" || !translated) {
      throw new Error("Empty translation");
    }

    return translated;
  });
}

async function retryingFetch(buildUrl, parseResponse) {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const url = typeof buildUrl === "function" ? buildUrl() : buildUrl;
      const response = await fetch(url);
      if (response.status === 429 || response.status === 503) {
        rotateGoogleClient();
        await sleep(RETRY_WAIT_MS * attempt);
        continue;
      }

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      return parseResponse(await response.json());
    } catch (error) {
      if (attempt === MAX_RETRIES) throw error;

      await sleep(RETRY_WAIT_MS * attempt);
    }
  }

  throw new Error("Translation request failed after retries.");
}
