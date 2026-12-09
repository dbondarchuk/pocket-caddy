/**
 * Keep only @pocket-caddy/server production dependencies in node_modules.
 *
 * The image build installs the whole monorepo (web toolchain included) so
 * Vite can bundle the UI and node-gyp can compile better-sqlite3. Yarn 1
 * cannot install a single workspace from that lockfile, so the runtime
 * stage prunes after the build instead of copying every package.
 *
 * Usage (repo root): node scripts/prune-server-prod-modules.mjs [--dry-run]
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const dryRun = process.argv.includes("--dry-run");
const root = process.cwd();
const serverDir = path.join(root, "server");
const rootModules = path.join(root, "node_modules");
const serverDist = path.join(serverDir, "dist");

function readPackage(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  } catch {
    return null;
  }
}

function resolvePackageDir(fromDir, name) {
  const segments = name.split("/");
  let dir = fromDir;
  while (true) {
    const candidate = path.join(dir, "node_modules", ...segments);
    if (fs.existsSync(path.join(candidate, "package.json"))) {
      return fs.realpathSync(candidate);
    }

    const parent = path.dirname(dir);
    if (parent === dir) return null;

    dir = parent;
  }
}

const keep = new Set();
const missing = [];

function visit(pkgDir, isRoot) {
  let real;
  try {
    real = fs.realpathSync(pkgDir);
  } catch {
    return;
  }

  if (!isRoot && keep.has(real)) return;

  const pkg = readPackage(real);
  if (!pkg) return;

  if (!isRoot) keep.add(real);

  for (const name of Object.keys(pkg.dependencies || {})) {
    const resolved = resolvePackageDir(real, name);
    if (!resolved) missing.push(`${pkg.name || real} -> ${name}`);
    else visit(resolved, false);
  }

  for (const name of Object.keys(pkg.optionalDependencies || {})) {
    const resolved = resolvePackageDir(real, name);
    if (resolved) visit(resolved, false);
  }
}

function packageName(specifier) {
  if (
    specifier.startsWith(".") ||
    specifier.startsWith("/") ||
    specifier.startsWith("node:")
  ) {
    return null;
  }

  if (specifier.startsWith("@")) {
    const [scope, name] = specifier.split("/");
    if (!name) return null;

    return `${scope}/${name}`;
  }

  return specifier.split("/")[0];
}

function serverImports() {
  const specifiers = new Set();
  const patterns = [
    /\bfrom\s+["']([^"']+)["']/g,
    /\bimport\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']/g,
    /\brequire\s*\(\s*["']([^"']+)["']/g,
  ];

  const files = [];
  const stack = [serverDist];
  while (stack.length) {
    const current = stack.pop();
    let stat;
    try {
      stat = fs.statSync(current);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(current)) {
        stack.push(path.join(current, entry));
      }

      continue;
    }

    if (!current.endsWith(".js")) continue;
    if (current.endsWith(".test.js") || current.endsWith(".spec.js")) continue;

    files.push(current);
  }

  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const pattern of patterns) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(source))) {
        const name = packageName(match[1]);
        if (name) specifiers.add(name);
      }
    }
  }

  return specifiers;
}

function dirSize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch {
      continue;
    }

    if (stat.isSymbolicLink()) continue;

    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(current)) {
        stack.push(path.join(current, entry));
      }
    } else if (stat.isFile()) {
      total += stat.size;
    }
  }

  return total;
}

function listPackages(modulesDir) {
  if (!fs.existsSync(modulesDir)) return [];

  const packages = [];
  for (const entry of fs.readdirSync(modulesDir)) {
    if (entry === ".bin" || entry.startsWith(".")) continue;

    const full = path.join(modulesDir, entry);
    let stat;
    try {
      stat = fs.lstatSync(full);
    } catch {
      continue;
    }

    if (entry.startsWith("@") && stat.isDirectory()) {
      for (const sub of fs.readdirSync(full)) {
        packages.push(path.join(full, sub));
      }

      continue;
    }

    packages.push(full);
  }

  return packages;
}

function pruneModules(modulesDir, removed) {
  for (const pkgDir of listPackages(modulesDir)) {
    if (!fs.existsSync(path.join(pkgDir, "package.json"))) continue;

    let real;
    try {
      real = fs.realpathSync(pkgDir);
    } catch {
      if (!dryRun) fs.rmSync(pkgDir, { recursive: true, force: true });
      continue;
    }

    if (keep.has(real)) {
      pruneModules(path.join(pkgDir, "node_modules"), removed);
      continue;
    }

    removed.push({
      name: path.relative(rootModules, pkgDir),
      size: dirSize(pkgDir),
    });

    if (!dryRun) fs.rmSync(pkgDir, { recursive: true, force: true });
  }
}

function stripSqliteBuild(pkgDir) {
  const release = path.join(pkgDir, "build", "Release");
  const addon = path.join(release, "better_sqlite3.node");
  if (!fs.existsSync(addon)) return 0;

  const junk = [
    path.join(pkgDir, "deps"),
    path.join(pkgDir, "src"),
    path.join(pkgDir, "binding.gyp"),
    path.join(pkgDir, "build", "Makefile"),
    path.join(pkgDir, "build", "config.gypi"),
    path.join(pkgDir, "build", "gyp-mac-tool"),
    path.join(pkgDir, "build", "binding.Makefile"),
    path.join(pkgDir, "build", "deps"),
    path.join(release, "obj"),
    path.join(release, "obj.target"),
    path.join(release, "sqlite3.a"),
    path.join(release, "test_extension.node"),
  ];

  if (fs.existsSync(path.join(pkgDir, "build"))) {
    for (const entry of fs.readdirSync(path.join(pkgDir, "build"))) {
      if (entry.endsWith(".mk")) junk.push(path.join(pkgDir, "build", entry));
    }
  }

  let bytes = 0;
  for (const target of junk) {
    if (!fs.existsSync(target)) continue;

    bytes += dirSize(target);
    if (!dryRun) fs.rmSync(target, { recursive: true, force: true });
  }

  return bytes;
}

function cleanupMetadata() {
  if (dryRun) return;

  const stack = [rootModules];
  while (stack.length) {
    const current = stack.pop();
    if (!fs.existsSync(current)) continue;

    for (const entry of fs.readdirSync(current)) {
      const full = path.join(current, entry);
      if (entry.startsWith("@")) {
        try {
          if (
            fs.statSync(full).isDirectory() &&
            fs.readdirSync(full).length === 0
          ) {
            fs.rmdirSync(full);
          }
        } catch {
          /* already removed */
        }

        continue;
      }

      if (entry === ".bin") {
        for (const bin of fs.readdirSync(full)) {
          const binPath = path.join(full, bin);
          try {
            const target = fs.readlinkSync(binPath);
            const resolved = path.resolve(path.dirname(binPath), target);
            if (!fs.existsSync(resolved)) fs.rmSync(binPath, { force: true });
          } catch {
            /* not a symlink */
          }
        }

        continue;
      }

      if (entry === ".cache" || entry === ".vite" || entry === ".vite-temp") {
        fs.rmSync(full, { recursive: true, force: true });
        continue;
      }

      let stat;
      try {
        stat = fs.lstatSync(full);
      } catch {
        continue;
      }

      if (stat.isDirectory() && entry === "node_modules") stack.push(full);
      else if (stat.isDirectory()) stack.push(path.join(full, "node_modules"));
    }
  }
}

function verifyRuntimeImports() {
  const checkFile = path.join(serverDir, ".prod-check.mjs");
  const source = `
import Database from "better-sqlite3";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyCookie from "@fastify/cookie";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { z } from "zod";
import * as jose from "jose";
import * as oidc from "openid-client";
import { Agent } from "undici";

const db = new Database(":memory:");
drizzle(db);
db.close();
if (typeof Fastify !== "function") throw new Error("fastify");
if (!fastifyStatic || !fastifyCookie || !z || !jose || !oidc || !Agent) {
  throw new Error("missing export");
}
console.log("runtime imports ok");
`;

  fs.writeFileSync(checkFile, source);
  let status = 0;
  try {
    const result = spawnSync(process.execPath, [checkFile], {
      cwd: root,
      stdio: "inherit",
    });

    status = result.status === 0 ? 0 : (result.status ?? 1);
  } finally {
    fs.rmSync(checkFile, { force: true });
  }

  if (status !== 0) process.exit(status);
}

const serverPkg = readPackage(serverDir);
if (!serverPkg) {
  console.error("server/package.json not found. Run this from the repo root.");
  process.exit(1);
}

if (!fs.existsSync(serverDist)) {
  console.error("server/dist is missing. Build the server before pruning.");
  process.exit(1);
}

visit(serverDir, true);

if (missing.length) {
  console.error("Missing production dependencies:");
  for (const item of missing) console.error(`  ${item}`);
  process.exit(1);
}

const outside = [...keep].filter(
  (dir) => dir !== rootModules && !dir.startsWith(rootModules + path.sep),
);

if (outside.length) {
  console.error("Production packages resolved outside node_modules:");
  for (const dir of outside) console.error(`  ${dir}`);
  process.exit(1);
}

const importErrors = [];
for (const name of serverImports()) {
  const resolved = resolvePackageDir(serverDir, name);
  if (!resolved || !keep.has(resolved)) {
    importErrors.push(name);
  }
}

if (importErrors.length) {
  console.error(
    "server/dist imports packages that are not production dependencies:",
  );

  for (const name of importErrors) console.error(`  ${name}`);
  process.exit(1);
}

const removed = [];
pruneModules(rootModules, removed);
const sqliteDir = resolvePackageDir(serverDir, "better-sqlite3");
const sqliteBytes = sqliteDir ? stripSqliteBuild(sqliteDir) : 0;
cleanupMetadata();

const removedBytes =
  removed.reduce((sum, item) => sum + item.size, 0) + sqliteBytes;

const fmt = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
removed.sort((a, b) => b.size - a.size);
console.log(
  `${dryRun ? "Would remove" : "Removed"} ${removed.length} packages (${fmt(removedBytes)})`,
);

for (const item of removed.slice(0, 20)) {
  console.log(`  ${fmt(item.size).padStart(8)}  ${item.name}`);
}

console.log(`Kept ${keep.size} packages`);

if (!dryRun) verifyRuntimeImports();
