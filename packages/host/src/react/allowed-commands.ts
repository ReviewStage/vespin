import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function allowedCommandsQuery(accountId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.ALLOWED_COMMANDS,
    accountId === undefined
      ? undefined
      : {
          ids: [accountId],
          follow: {
            kind: ACT_KIND.ALLOWED_COMMANDS_FOLLOW,
            retry: ACT_KIND.ALLOWED_COMMANDS_RETRY,
            key: undefined,
          },
        },
  );
}
