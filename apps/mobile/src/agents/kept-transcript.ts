import { shareAppState } from "@repo/host/app-state-reads";
import { keptItems } from "@repo/ui-native/kept";
import { itemKey, type TranscriptItem } from "@repo/ui-native/transcript-model";

export function keptTranscript(
  held: readonly TranscriptItem[],
  built: readonly TranscriptItem[],
): readonly TranscriptItem[] {
  const heldByKey = new Map(held.map((item) => [itemKey(item), item]));

  return keptItems(
    held,
    built.map((item) => {
      const was = heldByKey.get(itemKey(item));

      return was === undefined ? item : shareAppState(was, item);
    }),
  );
}
