import type { DroppedPictures } from "@repo/ui-native";

export async function takeDropped(
  dropped: DroppedPictures | Promise<DroppedPictures>,
  setReads: (change: (count: number) => number) => void,
  take: (pictures: DroppedPictures) => Promise<void>,
): Promise<void> {
  if ("uris" in dropped) return take(dropped);

  setReads((count) => count + 1);

  try {
    await take(await dropped);
  } finally {
    setReads((count) => count - 1);
  }
}
