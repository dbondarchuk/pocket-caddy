import { build } from "esbuild";
import fs from "node:fs";
import { builtinModules } from "node:module";

const builtins = new Set([
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`),
  "node:sqlite",
]);

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  sourcemap: true,
  external: ["better-sqlite3"],
  // CJS dependencies call require() for Node builtins. ESM has no require
  // unless we create one.
  banner: {
    js: `import { createRequire as __pocketCaddyCreateRequire } from "node:module";
const require = __pocketCaddyCreateRequire(import.meta.url);
`,
  },
  logLevel: "info",
});

const code = fs.readFileSync("dist/index.js", "utf8");
const specifiers = new Set();
for (const match of code.matchAll(
  /^(?:import|export)\s+(?:[\s\S]*?\sfrom\s+)?["']([^"']+)["']/gm,
)) {
  specifiers.add(match[1]);
}

for (const match of code.matchAll(/__require\(\s*["']([^"']+)["']/g)) {
  specifiers.add(match[1]);
}

const unexpected = [...specifiers].filter(
  (specifier) => specifier !== "better-sqlite3" && !builtins.has(specifier),
);

if (unexpected.length > 0) {
  console.error("Bundle still imports packages that should have been inlined:");
  for (const specifier of unexpected) console.error(`  ${specifier}`);
  process.exit(1);
}
