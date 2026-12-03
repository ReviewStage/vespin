import { type EmojiGroup, emojiGroups } from "@repo/features/emoji-model";
import { useEffect, useState } from "react";

let emojiRead: Promise<readonly EmojiGroup[]> | undefined;

function readEmoji(): Promise<readonly EmojiGroup[]> {
  if (emojiRead !== undefined) return emojiRead;

  const read = import("@repo/features/emoji-data").then((module) => emojiGroups(module.EMOJI_DATA));

  read.catch(() => {
    emojiRead = undefined;
  });
  emojiRead = read;

  return read;
}

export function useEmoji(wanted: boolean): readonly EmojiGroup[] | undefined {
  const [emoji, setEmoji] = useState<readonly EmojiGroup[] | undefined>(undefined);

  useEffect(() => {
    if (!wanted || emoji !== undefined) return;
    let standing = true;

    readEmoji().then(
      (read) => {
        if (standing) setEmoji(read);
      },
      () => undefined,
    );

    return () => {
      standing = false;
    };
  }, [wanted, emoji]);

  return emoji;
}
