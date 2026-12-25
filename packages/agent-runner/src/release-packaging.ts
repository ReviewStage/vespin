import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { AgentToolPin } from "./pins.js";

const KEPT_PINS = join(import.meta.dirname, "..", "..", "..", ".build", "pins");

const STAMP = "2026-01-01T00:00:00Z";

const GNU_TAR = process.platform === "darwin" ? "gtar" : "tar";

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

export async function keepPinned(
  pin: AgentToolPin,
  folder: string,
  scratch: string,
): Promise<void> {
  const saved = join(scratch, `${pin.NAME}.tgz`);
  writeFileSync(saved, await pinnedArchive(pin));
  const members = pin.MEMBERS.map((member) => `${pin.ROOT}/${member}`);
  execFileSync("tar", ["-xzf", saved, "-C", scratch, ...members]);

  for (const member of pin.MEMBERS) {
    mkdirSync(dirname(join(folder, member)), { recursive: true });
    copyFileSync(join(scratch, pin.ROOT, member), join(folder, member));
    chmodSync(join(folder, member), 0o755);
  }
}

export function packedRelease(staging: string, tarball: string, rootFolder: string): void {
  execFileSync(GNU_TAR, [
    "--create",
    "--gzip",
    "--file",
    tarball,
    "--directory",
    staging,
    "--owner=0",
    "--group=0",
    "--numeric-owner",
    "--mode=go-w,a-s",
    "--sort=name",
    `--mtime=${STAMP}`,
    rootFolder,
  ]);
}
