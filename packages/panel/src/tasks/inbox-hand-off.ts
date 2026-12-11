import { messageFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { InboxFields } from "@repo/features/inbox-digest";
import { HAND_OFF_WORDS, NOT_HANDED_OFF } from "@repo/features/inbox-write-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { STATUS_TONE } from "@repo/ui";
import { useCallback } from "react";
import { unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useMutationCalls } from "../mutation-calls.js";
import { showToast } from "../toast.js";
import { inboxItemChip } from "../toast-chip.js";
import type { InboxAnswer } from "./inbox-close.js";

const unreached = unreachedAs(AGENT_CALL_FAILURE.UNANSWERED);

export type InboxHandOff = (item: InboxFields, onRefused: () => void) => void;

function handOffRefusal(answer: InboxAnswer): string | undefined {
  if (!("failure" in answer)) return answer.taken ? undefined : NOT_HANDED_OFF[answer.item.status];

  switch (answer.failure) {
    case AGENT_CALL_FAILURE.AGENT_NOT_READY:
      return HAND_OFF_WORDS.NO_CHIEF;
    case AGENT_CALL_FAILURE.NOT_PERMITTED:
      return HAND_OFF_WORDS.NOT_YOURS;
    default:
      return messageFailureWords(answer.failure);
  }
}

export function useInboxHandOff(): InboxHandOff {
  const { mutateAsync: handOff } = useMutationCalls(actMutation(ACT_KIND.AGENTS_INBOX_HAND_OFF));

  return useCallback(
    (item, onRefused) => {
      void handOff({ itemId: item.id, revision: item.revision, clientKey: crypto.randomUUID() })
        .catch(unreached)
        .then((answer) => {
          const refused = handOffRefusal(answer);

          if (refused === undefined) {
            showToast({
              words: HAND_OFF_WORDS.HANDED,
              tone: STATUS_TONE.COMPLETE,
              chip: inboxItemChip([item]),
              replayUnmasked: true,
            });

            return;
          }

          onRefused();
          showToast({
            words: refused,
            tone: STATUS_TONE.DANGER,
            replayUnmasked: true,
            failure: {
              surface: FAILURE_SURFACE.INBOX_HAND_OFF,
              cause: answer,
              about: { inboxItemId: item.id, agentId: item.agentId },
              ...("failure" in answer ? undefined : { refused: true }),
            },
          });
        });
    },
    [handOff],
  );
}
