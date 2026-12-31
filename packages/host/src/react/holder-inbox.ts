import type { AgentInboxScope } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function holderInboxQuery(holder: AgentInboxScope | undefined) {
  return liveReadQuery(
    LIVE_READ.HOLDER_INBOX,
    holder === undefined
      ? undefined
      : {
          ids: [holder.kind, holder.id],
          follow: {
            kind: ACT_KIND.AGENTS_INBOX_FOLLOW,
            retry: ACT_KIND.AGENTS_INBOX_RETRY,
            key: { kind: holder.kind, id: holder.id },
          },
        },
  );
}
