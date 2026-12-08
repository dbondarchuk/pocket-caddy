const { resolve } = require("node:path");
const prettierConfig = require("eslint-config-prettier/flat");
const eslintPluginPrettierRecommended = require("eslint-plugin-prettier/recommended");
const reactHooks = require("eslint-plugin-react-hooks");
const tsParser = require("@typescript-eslint/parser");
const paddingLines = require("./rules/padding-lines");

const project = resolve(process.cwd(), "tsconfig.json");

/** @type {import("eslint").Linter.Config[]} */
module.exports = [
  prettierConfig,
  eslintPluginPrettierRecommended,
  {
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
      },
      globals: {
        React: true,
        JSX: true,
      },
    },
    settings: {
      "import/resolver": {
        typescript: {
          project,
        },
      },
    },
    files: ["**/*.js?(x)", "**/*.ts?(x)"],
  },
  {
    ignores: [
      ".*.js",
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/coverage/**",
      "**/.next/**",
      "**/out/**",
      "**/public/_pagefind/**",
      "**/.cursor/**",
      "**/next-env.d.ts",
      "**/*.generated.ts",
    ],
  },
  {
    plugins: {
      "react-hooks": reactHooks,
      "pocket-caddy": {
        rules: {
          "padding-lines": paddingLines,
        },
      },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Warn so existing code does not fail `npm run lint`.
      // `eslint --fix` and editor save still apply it.
      "pocket-caddy/padding-lines": "warn",
    },
  },
];
