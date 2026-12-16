import type { UnparsedWireValue } from "@repo/wire";
import { Option, Schema } from "effect";

const SEEN_IDS_MAX = 64;

const SEEN_ID_MAX_CHARS = 64;

const seenIdsJson = Schema.fromJsonString(
  Schema.Array(Schema.String.check(Schema.isMaxLength(SEEN_ID_MAX_CHARS))).check(
    Schema.isMaxLength(SEEN_IDS_MAX),
  ),
);

const decodeSeenIds = Schema.decodeUnknownOption(seenIdsJson);

export const encodeSeenIds = Schema.encodeSync(seenIdsJson);

export function seenIdsFrom(value: UnparsedWireValue): readonly string[] {
  return Option.getOrElse(decodeSeenIds(value), () => []);
}

function seenIdsMerged(one: UnparsedWireValue, other: UnparsedWireValue): readonly string[] {
  return [...new Set([...seenIdsFrom(one), ...seenIdsFrom(other)])].sort().slice(0, SEEN_IDS_MAX);
}

export function isSeenIdsJson(value: UnparsedWireValue): value is string {
  return Option.isSome(decodeSeenIds(value));
}

export function seenIdsUnion(one: UnparsedWireValue, other: UnparsedWireValue): string | undefined {
  const ids = seenIdsMerged(one, other);

  return ids.length === 0 ? undefined : encodeSeenIds(ids);
}

export function seenIdsWith(stored: UnparsedWireValue, id: string): string {
  return encodeSeenIds(seenIdsMerged(stored, encodeSeenIds([id])));
}
