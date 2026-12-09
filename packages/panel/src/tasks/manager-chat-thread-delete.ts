import { CHAT_THREAD_DELETE_WORDS } from "@repo/features/manager-chat-view";
import { FAILURE_SURFACE, failureAboutOf } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { STATUS_TONE } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { useCallback } from "react";
import { pressMutation } from "../act-mutations.js";
import { showToast } from "../toast.js";

export type ChatThreadDelete = (root: string) => void;

export function useChatThreadDelete(agentId: string): ChatThreadDelete {
  const { mutateAsync: remove } = useMutation(pressMutation(ACT_KIND.AGENTS_CHAT_THREAD_DELETE));

  return useCallback(
    (root: string) => {
      void remove({ agentId, messageId: root, clientKey: crypto.randomUUID() }).then(
        (answer) => {
          if (!("failure" in answer)) return;

          showToast({
            words: CHAT_THREAD_DELETE_WORDS.REFUSED,
            tone: STATUS_TONE.DANGER,
            failure: {
              surface: FAILURE_SURFACE.ACT,
              act: ACT_KIND.AGENTS_CHAT_THREAD_DELETE,
              cause: answer,
              about: failureAboutOf({ agentId }),
            },
          });
        },
        () => undefined,
      );
    },
    [agentId, remove],
  );
}
