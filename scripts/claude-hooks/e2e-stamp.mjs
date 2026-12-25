import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";

export function repoStampPath(cwd) {
  const key = createHash("sha256").update(cwd).digest("hex").slice(0, 16);

  return path.join(os.tmpdir(), `vespin-e2e-stamp-${key}`);
}

export function worktreeDigest(cwd) {
  const options = { cwd, maxBuffer: Number.POSITIVE_INFINITY };
  const status = execFileSync("git", ["status", "--porcelain"], options);
  const diff = execFileSync("git", ["diff", "HEAD"], options);

  return createHash("sha256").update(status).update("\0").update(diff).digest("hex");
}
