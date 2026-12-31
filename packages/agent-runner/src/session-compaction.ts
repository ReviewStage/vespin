import { Option, Schema } from "effect";
import type { RunnerTranscriptPage } from "./protocol.js";

const CONVERSATION_TYPES: ReadonlySet<unknown> = new Set([
  "user",
  "assistant",
  "system",
  "attachment",
]);

const COMPACTION = { TYPE: "system", SUBTYPE: "compact_boundary" } as const;

const CompactionSchema = Schema.Struct({
  compactMetadata: Schema.optionalKey(
    Schema.Struct({
      preservedMessages: Schema.optionalKey(Schema.Struct({ uuids: Schema.Array(Schema.String) })),
      preservedSegment: Schema.optionalKey(
        Schema.Struct({ headUuid: Schema.String, tailUuid: Schema.String }),
      ),
    }),
  ),
});

const decodeCompaction = Schema.decodeUnknownOption(CompactionSchema);

const decodeUuid = Schema.decodeUnknownOption(Schema.Struct({ uuid: Schema.String }));

type Entry = RunnerTranscriptPage["entries"][number];

export function conversationUuidOf(entry: Entry): string | undefined {
  if (!CONVERSATION_TYPES.has(entry.type)) return undefined;

  return Option.getOrUndefined(decodeUuid(entry))?.uuid;
}

export function isCompaction(entry: Entry): boolean {
  return entry.type === COMPACTION.TYPE && entry.subtype === COMPACTION.SUBTYPE;
}

export function preservedOf(entry: Entry): Option.Option<readonly string[]> {
  return Option.map(decodeCompaction(entry), ({ compactMetadata }) => {
    const listed = compactMetadata?.preservedMessages;
    const segment = compactMetadata?.preservedSegment;

    if (listed !== undefined) return [...new Set(listed.uuids)];

    return segment === undefined ? [] : [...new Set([segment.headUuid, segment.tailUuid])];
  });
}
