import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import { messageQuoteOf } from "@repo/features/message-quotes-live";
import { ACT_KIND } from "@repo/host/acts";
import { selectMessageQuotes } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { messageQuotesKeyOf } from "@repo/host/pool-rows";
import { LINKED_MESSAGE, type LinkedMessageRead } from "@repo/ui-native";
import { useMemo } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";

export function useLinkedMessage(
  linked: LinkedMessageKey,
  { agentId, messageId }: LinkedMessageKey,
): LinkedMessageRead {
  const acts = useHostActs();
  const key = useMemo(() => messageQuotesKeyOf({ agentId, messageId }), [agentId, messageId]);

  useLiveFollow(key.value, () => acts[ACT_KIND.POOL_ROWS_FOLLOW](key));

  const select = useMemo(() => selectMessageQuotes(key.value), [key]);
  const read = useHeld(select);

  if (read.standing === HELD_STANDING.NEVER) return { state: LINKED_MESSAGE.READING };

  const preview = messageQuoteOf(heldValue(read) ?? [], linked);

  return preview === undefined
    ? { state: LINKED_MESSAGE.REFUSED }
    : { state: LINKED_MESSAGE.SHOWN, preview };
}
