import type { InboxSearchPlace } from "@repo/features/inbox-service-search";
import { ACT_KIND } from "@repo/host/acts";
import type { AppInboxItems } from "@repo/host/app-state";
import { heldValue } from "@repo/host/held-read";
import {
  inboxFoundQuery,
  useRead,
  useInboxServiceSearch as useServiceSearch,
} from "@repo/host/react";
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
  const { asks, searching } = useServiceSearch(
    { place, ask: (params) => askAct(ACT_KIND.AGENTS_INBOX_SEARCH, params) },
    typed,
    asked,
  );

  const read = heldValue(useRead(inboxFoundQuery(asks ? place : undefined)));

  return { found: asks ? read?.items : undefined, searching };
}
