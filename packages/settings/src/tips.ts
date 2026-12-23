import type { UnparsedWireValue } from "@repo/wire";
import { seenIdsFrom, seenIdsUnion, seenIdsWith } from "./seen-ids.js";

export function tipsSeenFrom(stored: UnparsedWireValue): readonly string[] {
  return seenIdsFrom(stored);
}

export function tipsSeenUnion(
  one: UnparsedWireValue,
  other: UnparsedWireValue,
): string | undefined {
  return seenIdsUnion(one, other);
}

export function tipsSeenWith(stored: UnparsedWireValue, id: string): string {
  return seenIdsWith(stored, id);
}
