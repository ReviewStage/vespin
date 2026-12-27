import { Readable } from "node:stream";
import { promisify } from "node:util";
import { createGunzip, gzip } from "node:zlib";
import type { SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";
import { Option } from "effect";
import { conversationUuidOf, isCompaction, preservedOf } from "./session-compaction.js";

const NEWLINE = 0x0a;

const gzipped = promisify(gzip);

export function gzippedLines(entries: readonly SessionStoreEntry[]): Promise<Buffer> {
  return gzipped(entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
}

async function* entriesOf(file: Uint8Array): AsyncGenerator<SessionStoreEntry> {
  let held: Buffer[] = [];

  for await (const chunk of Readable.from([file]).pipe(createGunzip())) {
    const bytes: Buffer = chunk;
    let from = 0;
    let end = bytes.indexOf(NEWLINE);

    while (end !== -1) {
      held.push(bytes.subarray(from, end));
      yield JSON.parse(Buffer.concat(held).toString("utf8"));
      held = [];
      from = end + 1;
      end = bytes.indexOf(NEWLINE, from);
    }

    held.push(bytes.subarray(from));
  }
}

async function latestCompactionStart(file: Uint8Array): Promise<number> {
  const placeOf = new Map<string, number>();
  let start = 0;
  let index = 0;

  for await (const entry of entriesOf(file)) {
    const uuid = conversationUuidOf(entry);

    if (uuid !== undefined && isCompaction(entry)) {
      const places = Option.map(preservedOf(entry), (uuids) =>
        uuids.map((preserved) => placeOf.get(preserved) ?? 0),
      );

      start = Math.min(index, ...Option.getOrElse(places, () => [0]));
    }

    if (uuid !== undefined) placeOf.set(uuid, index);
    index += 1;
  }

  return start;
}

export async function readSessionFile(
  file: Uint8Array,
  options: { readonly fromLatestCompaction: boolean },
): Promise<SessionStoreEntry[]> {
  const start = options.fromLatestCompaction ? await latestCompactionStart(file) : 0;
  const entries: SessionStoreEntry[] = [];
  let index = 0;

  for await (const entry of entriesOf(file)) {
    if (index >= start || conversationUuidOf(entry) === undefined) entries.push(entry);
    index += 1;
  }

  return entries;
}
