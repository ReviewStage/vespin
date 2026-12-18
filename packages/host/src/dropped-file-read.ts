import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import path from "node:path";
import { MAX_MEDIA_FILE_BYTES } from "@repo/features/video-signature";
import { DROPPED_FILE, type DroppedFileLook } from "./dropped-files.js";

const HELD_FOR_MS = 120_000;

const ELSEWHERE: DroppedFileLook = { kind: DROPPED_FILE.ELSEWHERE };

async function lookAt(file: string): Promise<DroppedFileLook> {
  const stats = await lstat(file).catch(() => undefined);

  if (stats === undefined || !stats.isFile() || stats.size > MAX_MEDIA_FILE_BYTES) return ELSEWHERE;

  return { kind: DROPPED_FILE.FILE, inCloud: stats.size > 0 && stats.blocks === 0 };
}

async function readAt(
  file: string,
  download: (file: string) => Promise<boolean>,
): Promise<Uint8Array | undefined> {
  const look = await lookAt(file);

  if (look.kind !== DROPPED_FILE.FILE) return undefined;

  if (look.inCloud && !(await download(file))) return undefined;
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => undefined);

  if (handle === undefined) return undefined;

  try {
    const stats = await handle.stat();

    if (!stats.isFile() || stats.size > MAX_MEDIA_FILE_BYTES) return undefined;

    return await handle.readFile();
  } catch {
    return undefined;
  } finally {
    await handle.close();
  }
}

export interface DroppedFileGrants<Owner extends object> {
  readonly grant: (owner: Owner, files: readonly string[]) => void;
  readonly look: (owner: Owner, file: string) => Promise<DroppedFileLook>;
  readonly read: (owner: Owner, file: string) => Promise<Uint8Array | undefined>;
}

export interface DroppedFileMachine {
  readonly now: () => number;
  readonly download: (file: string) => Promise<boolean>;
}

export function droppedFileGrants<Owner extends object>({
  now,
  download,
}: DroppedFileMachine): DroppedFileGrants<Owner> {
  const granted = new WeakMap<Owner, Map<string, number>>();

  const holds = (owner: Owner, file: string) => {
    const at = granted.get(owner)?.get(file);

    return at !== undefined && now() - at <= HELD_FOR_MS;
  };

  return {
    grant: (owner, files) => {
      const held = granted.get(owner) ?? new Map<string, number>();

      for (const [file, at] of held) if (now() - at > HELD_FOR_MS) held.delete(file);

      for (const file of files) if (path.isAbsolute(file)) held.set(file, now());
      granted.set(owner, held);
    },
    look: (owner, file) => (holds(owner, file) ? lookAt(file) : Promise.resolve(ELSEWHERE)),
    read: async (owner, file) => {
      if (!holds(owner, file)) return undefined;
      const bytes = await readAt(file, download);
      const held = granted.get(owner);

      for (const [each, at] of held ?? []) {
        if (now() - at <= HELD_FOR_MS) held?.set(each, now());
      }

      return bytes;
    },
  };
}
