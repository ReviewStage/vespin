import { readFileSync, writeFileSync } from "node:fs";
import { repoStampPath, worktreeDigest } from "./e2e-stamp.mjs";

const E2E_COMMAND = /\b(pnpm\s+test:e2e|playwright\s+test)\b/;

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
