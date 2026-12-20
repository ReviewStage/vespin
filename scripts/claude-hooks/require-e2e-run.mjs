import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const UI_PREFIXES = [
  "apps/web/src/",
  "apps/web/e2e/",
  "apps/web/playwright.config.ts",
  "packages/panel/src/",
  "packages/ui/src/",
];

function repoStampPath(cwd) {
  const key = createHash("sha256").update(cwd).digest("hex").slice(0, 16);

  return path.join(os.tmpdir(), `vespin-e2e-stamp-${key}`);
}

function worktreeDigest(cwd) {
  const status = execFileSync("git", ["status", "--porcelain"], { cwd, encoding: "utf8" });
  const diff = execFileSync("git", ["diff", "HEAD"], { cwd, encoding: "utf8" });

  return createHash("sha256").update(status).update("\0").update(diff).digest("hex");
}

function changedFiles(cwd) {
  const diff = execFileSync("git", ["diff", "--name-only", "HEAD"], { cwd, encoding: "utf8" });

  const untracked = execFileSync("git", ["ls-files", "--others", "--exclude-standard"], {
    cwd,
    encoding: "utf8",
  });

  return [...diff.split("\n"), ...untracked.split("\n")].filter((line) => line.length > 0);
}

const raw = readFileSync(0, "utf8").trim();
const payload = raw.length > 0 ? JSON.parse(raw) : {};

if (payload?.stop_hook_active === true) process.exit(0);

const cwd = payload?.cwd ? String(payload.cwd) : process.cwd();

let touched = [];

try {
  touched = changedFiles(cwd);
} catch {
  process.exit(0);
}

const touchesUi = touched.some((file) => UI_PREFIXES.some((prefix) => file.startsWith(prefix)));

if (!touchesUi) process.exit(0);

const stampPath = repoStampPath(cwd);
const current = worktreeDigest(cwd);
const recorded = existsSync(stampPath) ? readFileSync(stampPath, "utf8").trim() : "";

if (recorded !== current) {
  process.stdout.write(
    JSON.stringify({
      decision: "block",
      reason:
        "UI or E2E files changed since the last passing run. Run `pnpm test:e2e` before stopping.",
    }),
  );
}
