import { readFileSync } from "node:fs";
import path from "node:path";

const PROTECTED_PREFIX = "apps/web/e2e/";
const PROTECTED_CONFIG = "apps/web/playwright.config.ts";

function isProtectedPath(filePath) {
  const normalized = path.posix.normalize(filePath.replaceAll("\\", "/"));

  return (
    normalized === PROTECTED_CONFIG ||
    normalized.endsWith(`/${PROTECTED_CONFIG}`) ||
    normalized.startsWith(PROTECTED_PREFIX) ||
    normalized.includes(`/${PROTECTED_PREFIX}`)
  );
}

const raw = readFileSync(0, "utf8").trim();

if (raw.length === 0) process.exit(0);

const payload = JSON.parse(raw);
const filePath = String(payload?.tool_input?.file_path ?? payload?.tool_input?.path ?? "");

if (filePath.length > 0 && isProtectedPath(filePath)) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason:
          "Changing Playwright E2E user-journey tests requires asking the user first.",
      },
    }),
  );
}
