import { createHash } from "node:crypto";

export function toolsHashOf(tools: readonly unknown[]): string {
  return createHash("sha256").update(JSON.stringify(tools)).digest("hex");
}
