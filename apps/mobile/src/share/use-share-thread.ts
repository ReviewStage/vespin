import type { ShareThread } from "@repo/features/ios-share-chats";
import type { ShareOpenThread, SharePicked } from "@repo/features/ios-share-page-model";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useCallback, useState } from "react";
import { useManagerChatThread, useManagerChatThreadRetry } from "../agents/use-agent.js";

export function useShareThread(initial?: ShareOpenThread | undefined) {
  const [open, setOpen] = useState(initial);
  const held = useManagerChatThread(open?.to ?? "", open?.root);
  const onRetryThread = useManagerChatThreadRetry(open?.to ?? "", open?.root ?? "");

  const onPicked = useCallback(
    (picked: SharePicked | undefined) =>
      setOpen(picked?.thread === undefined ? undefined : { to: picked.id, root: picked.thread }),
    [],
  );

  const threadOf = (to: string, root: string): ShareThread | undefined =>
    open?.to === to && open.root === root
      ? { read: heldValue(held), failed: held.standing === HELD_STANDING.NEVER_FAILED }
      : undefined;

  return { onPicked, threadOf, onRetryThread };
}
