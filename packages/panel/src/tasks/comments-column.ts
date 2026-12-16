import { useState } from "react";
import { usePhoneRoom } from "../stage-room.js";
import { keptFlag, keptKey, useKept } from "../use-kept.js";

export const COMMENTS_COLUMN = {
  PAGE: keptKey("app.pageCommentsColumnOpen", keptFlag),
  MEDIA: keptKey("app.mediaCommentsColumnOpen", keptFlag),
} as const;

export type CommentsColumnKey = (typeof COMMENTS_COLUMN)[keyof typeof COMMENTS_COLUMN];

export function useCommentsColumn(
  key: CommentsColumnKey,
  asked = false,
): readonly [boolean, (change: (was: boolean) => boolean) => void] {
  const phone = usePhoneRoom();
  const [kept, keep] = useKept(key, false);
  const [shown, setShown] = useState<boolean | undefined>(asked ? true : undefined);
  const open = shown ?? (phone ? false : kept);

  const change = (changed: (was: boolean) => boolean) => {
    const next = changed(open);

    if (phone) {
      setShown(next);

      return;
    }

    keep(next);
    setShown(undefined);
  };

  return [open, change];
}
