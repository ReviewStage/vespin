import type { InboxSearchPlace } from "@repo/features/inbox-service-search";
import { ACT_KIND } from "@repo/host/acts";
import {
  type InboxServiceSearchRead,
  useInboxServiceSearch as useServiceSearch,
} from "@repo/host/react";
import { useHostActs } from "../host/host-provider.js";

export function useInboxServiceSearch(
  place: InboxSearchPlace,
  typed: string,
  asked: boolean,
): InboxServiceSearchRead {
  const acts = useHostActs();

  return useServiceSearch(
    { place, ask: (params) => acts[ACT_KIND.AGENTS_INBOX_SEARCH](params) },
    typed,
    asked,
  );
}
