import {
  type InboxSearchPlace,
  inboxServiceSearch,
  serviceInboxSearchQuery,
} from "@repo/features/inbox-service-search";
import { ACT_KIND } from "@repo/host/acts";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useHostActs } from "../host/host-provider.js";

export interface InboxServiceSearchRead {
  readonly asks: boolean;
  readonly searching: boolean;
}

export function useInboxServiceSearch(
  place: InboxSearchPlace,
  typed: string,
  asked: boolean,
): InboxServiceSearchRead {
  const acts = useHostActs();

  const [search] = useState(() =>
    inboxServiceSearch({ place, ask: (params) => acts[ACT_KIND.AGENTS_INBOX_SEARCH](params) }),
  );

  const words = asked ? typed : "";
  const asks = serviceInboxSearchQuery(words) !== undefined;

  useEffect(() => {
    if (asks) search.type(words);
    else search.leave();
  }, [search, words, asks]);

  useEffect(() => () => search.leave(), [search]);

  const searching = useSyncExternalStore(search.subscribe, search.searching);

  return { asks, searching };
}
