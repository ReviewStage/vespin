import {
  type InboxSearchPlace,
  type InboxServiceSearchOptions,
  inboxServiceSearch,
  serviceInboxSearchQuery,
} from "@repo/features/inbox-service-search";
import { LIVE_READ } from "@repo/features/live-wire";
import { useEffect, useState, useSyncExternalStore } from "react";
import { liveReadQuery } from "./live-read-query.js";

export function inboxFoundQuery(place: InboxSearchPlace | undefined) {
  return liveReadQuery(LIVE_READ.INBOX_FOUND, place === undefined ? undefined : { ids: [place] });
}

export interface InboxServiceSearchRead {
  readonly asks: boolean;
  readonly searching: boolean;
}

export function useInboxServiceSearch(
  options: InboxServiceSearchOptions,
  typed: string,
  asked: boolean,
): InboxServiceSearchRead {
  const [search] = useState(() => inboxServiceSearch(options));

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
