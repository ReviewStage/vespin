import { createHash } from "node:crypto";

export function oauthStateHash(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}
