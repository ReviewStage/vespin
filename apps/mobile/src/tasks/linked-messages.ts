import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import { messageQuoteOf } from "@repo/features/message-quotes-live";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { messageQuotesKeyOf, type POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { poolRowsQuery, useRead } from "@repo/host/react";
import { LINKED_MESSAGE, type LinkedMessageRead } from "@repo/ui-native";

type QuoteRows = readonly PoolKindRows[typeof POOL_KIND.MESSAGE_QUOTES][];

export function useLinkedMessage(
  linked: LinkedMessageKey,
  holder: LinkedMessageKey,
): LinkedMessageRead {
  const { kind, index, value } = messageQuotesKeyOf(holder);
  const read = useRead(poolRowsQuery(kind, index, value));

  if (read.standing === HELD_STANDING.NEVER) return { state: LINKED_MESSAGE.READING };

  // SAFETY: the host lays a kind's rows at that kind's place in the pool's slice, which the query names.
  const holders = heldValue(read) as QuoteRows | undefined;
  const preview = messageQuoteOf(holders ?? [], linked);

  return preview === undefined
    ? { state: LINKED_MESSAGE.REFUSED }
    : { state: LINKED_MESSAGE.SHOWN, preview };
}
