import { randomUUID } from "node:crypto";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export function writePrivately(to: string, contents: string | Buffer): void {
  const copying = `${to}.${randomUUID()}`;
  mkdirSync(dirname(to), { recursive: true, mode: 0o700 });

  try {
    writeFileSync(copying, contents, { flag: "wx", mode: 0o600 });
    renameSync(copying, to);
  } catch (cause) {
    rmSync(copying, { force: true });
    throw cause;
  }
}
