import { SHARE_SEND_KIND, type ShareSend } from "@repo/features/ios-share-send";
import { ACT_KIND } from "@repo/host/acts";
import { useCallback } from "react";
import { useHostActs } from "../host/host-provider.js";

export function useShareSend(): (send: ShareSend) => Promise<boolean> {
  const acts = useHostActs();

  const sent = useCallback(
    (send: ShareSend): Promise<boolean> => {
      switch (send.kind) {
        case SHARE_SEND_KIND.MANAGER_CHAT:
          return acts[ACT_KIND.AGENTS_CHAT_SEND](send.params).then(
            (answer) => !("failure" in answer),
          );
        case SHARE_SEND_KIND.AGENT_MESSAGE:
          return acts[ACT_KIND.AGENTS_MESSAGE](send.params).then(
            (answer) => !("failure" in answer),
          );
        case SHARE_SEND_KIND.THREAD_REPLY:
          return acts[ACT_KIND.AGENTS_INBOX_MESSAGE](send.params).then(
            (answer) => !("failure" in answer),
          );
      }
    },
    [acts],
  );

  return useCallback(
    (send) =>
      sent(send).catch((cause: unknown) => {
        console.error("Failed to write the share.", cause);

        return false;
      }),
    [sent],
  );
}
