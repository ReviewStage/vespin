import {
  type InboxSearchPlace,
  inboxServiceSearch,
  serviceInboxSearchQuery,
} from "@repo/features/inbox-service-search";
import { ACT_KIND } from "@repo/host/acts";
import type { AppInboxItems } from "@repo/host/app-state";
import { heldValue } from "@repo/host/held-read";
import { inboxFoundQuery, useRead } from "@repo/host/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { askAct } from "../act.js";

export interface InboxServiceSearchRead {
  readonly found: AppInboxItems | undefined;
  readonly searching: boolean;
}

export function useInboxServiceSearch(
  place: InboxSearchPlace,
  typed: string,
  asked: boolean,
): InboxServiceSearchRead {
  const [search] = useState(() =>
    inboxServiceSearch({ place, ask: (params) => askAct(ACT_KIND.AGENTS_INBOX_SEARCH, params) }),
  );

  const words = asked ? typed : "";

  const asks = serviceInboxSearchQuery(words) !== undefined;

  useEffect(() => {
    if (asks) search.type(words);
    else search.leave();
  }, [search, words, asks]);

  useEffect(() => () => search.leave(), [search]);

  const searching = useSyncExternalStore(search.subscribe, search.searching);
  const read = heldValue(useRead(inboxFoundQuery(asks ? place : undefined)));

  return { found: asks ? read?.items : undefined, searching };
}
