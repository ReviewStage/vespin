import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const E2E_COMMAND = /\b(pnpm\s+test:e2e|playwright\s+test)\b/;

function repoStampPath(cwd) {
  const key = createHash("sha256").update(cwd).digest("hex").slice(0, 16);

  return path.join(os.tmpdir(), `vespin-e2e-stamp-${key}`);
}

function worktreeDigest(cwd) {
  const status = execFileSync("git", ["status", "--porcelain"], { cwd, encoding: "utf8" });
  const diff = execFileSync("git", ["diff", "HEAD"], { cwd, encoding: "utf8" });

  return createHash("sha256").update(status).update("\0").update(diff).digest("hex");
}

const raw = readFileSync(0, "utf8").trim();

if (raw.length === 0) process.exit(0);

const payload = JSON.parse(raw);
const command = String(payload?.tool_input?.command ?? "");
const exitCode = payload?.tool_response?.exitCode ?? payload?.tool_response?.exit_code ?? 0;

if (E2E_COMMAND.test(command) && exitCode === 0) {
  const cwd = payload?.cwd ? String(payload.cwd) : process.cwd();

  try {
    writeFileSync(repoStampPath(cwd), worktreeDigest(cwd), "utf8");
  } catch {}
}
