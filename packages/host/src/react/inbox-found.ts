import type { InboxSearchPlace } from "@repo/features/inbox-service-search";
import { LIVE_READ } from "@repo/features/live-wire";
import { liveReadQuery } from "./live-read-query.js";

export function inboxFoundQuery(place: InboxSearchPlace | undefined) {
  return liveReadQuery(LIVE_READ.INBOX_FOUND, place === undefined ? undefined : { ids: [place] });
}
