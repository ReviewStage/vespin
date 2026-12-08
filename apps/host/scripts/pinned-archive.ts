import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentToolPin } from "@repo/agent-runner/pins";

const KEPT_PINS = join(import.meta.dirname, "..", "..", "..", ".build", "pins");

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function isPinned(pin: AgentToolPin, archive: Uint8Array): boolean {
  return archive.length === pin.BYTES && sha256(archive) === pin.SHA256;
}

export async function pinnedArchive(pin: AgentToolPin): Promise<Uint8Array> {
  const kept = join(KEPT_PINS, `${pin.NAME}-${pin.SHA256}.tgz`);

  if (existsSync(kept)) {
    const archive = new Uint8Array(readFileSync(kept));

    if (isPinned(pin, archive)) return archive;
  }

  const response = await fetch(pin.ARCHIVE);

  if (!response.ok) throw new Error(`${pin.ARCHIVE} answered ${response.status}`);
  const archive = new Uint8Array(await response.arrayBuffer());

  if (archive.length !== pin.BYTES) {
    throw new Error(`${pin.ARCHIVE} is ${archive.length} bytes, not the pinned ${pin.BYTES}`);
  }

  if (!isPinned(pin, archive)) throw new Error(`${pin.ARCHIVE} is not the pinned build`);
  mkdirSync(KEPT_PINS, { recursive: true });
  writeFileSync(kept, archive);

  return archive;
}
