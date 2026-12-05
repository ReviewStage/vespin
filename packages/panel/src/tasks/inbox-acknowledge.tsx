import { messageFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import type { InboxFields } from "@repo/features/inbox-digest";
import { INBOX_REPLY, INBOX_STATUS } from "@repo/features/inbox-wire";
import {
  ACKNOWLEDGE_UNTAKEN,
  ACKNOWLEDGED_ONE,
  acknowledgedNote,
  acknowledgedWords,
  NOT_ACKNOWLEDGED,
  type TookBack,
} from "@repo/features/inbox-write-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { useCallback, useRef } from "react";
import { unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useMutationCalls } from "../mutation-calls.js";
import { inboxItemChip } from "../toast-chip.js";
import { pressTakeBack, type TakeBackWrite } from "../undo-stack.js";
import {
  type InboxAnswer,
  refusedSettles,
  type Send,
  type Settles,
  type TakeBackDoor,
  tookBack,
  untakenSettles,
} from "./inbox-close.js";

const unreached = unreachedAs(AGENT_CALL_FAILURE.UNANSWERED);

export type InboxAcknowledger = (items: readonly InboxFields[]) => void;

interface AcknowledgeDoors {
  readonly nod: Send<typeof ACT_KIND.AGENTS_INBOX_ANSWER>;
  readonly takeBack: TakeBackDoor;
}

function refusalWords(answer: InboxAnswer): string | undefined {
  if ("failure" in answer) return messageFailureWords(answer.failure);

  return answer.taken || answer.item.status !== INBOX_STATUS.OPEN ? undefined : NOT_ACKNOWLEDGED;
}

const ACKNOWLEDGE_WRITE = {
  words: ({ items }) => (items.length === 1 ? `${ACKNOWLEDGED_ONE}:` : acknowledgedWords(items)),
  chip: ({ items }) => inboxItemChip(items),
  unmasked: () => true,
  act: ({ nod }, { items, keys }) =>
    Promise.all(
      items.map((item, at) =>
        nod({
          itemId: item.id,
          revision: item.revision,
          reply: INBOX_REPLY.ACKNOWLEDGED,
          clientKey: keys[at] ?? "",
        }).catch(unreached),
      ),
    ),
  undo: ({ takeBack }, settles) => tookBack(takeBack, settles),
  refused: (settles, answers) =>
    refusedSettles(settles, answers, refusalWords, acknowledgedNote, FAILURE_SURFACE.INBOX_ANSWER),
  unheld: (settles, answers) =>
    untakenSettles(settles, answers, ACKNOWLEDGE_UNTAKEN, FAILURE_SURFACE.INBOX_ANSWER),
} satisfies TakeBackWrite<AcknowledgeDoors, Settles, readonly InboxAnswer[], readonly TookBack[]>;

export function useInboxAcknowledger(): InboxAcknowledger {
  const { mutateAsync: nod } = useMutationCalls(actMutation(ACT_KIND.AGENTS_INBOX_ANSWER));
  const { mutateAsync: takeBack } = useMutationCalls(actMutation(ACT_KIND.AGENTS_INBOX_TAKE_BACK));
  const out = useRef(new Set<string>());

  return useCallback(
    (items: readonly InboxFields[]) => {
      const nodding = items.filter((item) => !out.current.has(item.id));

      if (nodding.length === 0) return;

      for (const item of nodding) out.current.add(item.id);
      const settles = { items: nodding, keys: nodding.map(() => crypto.randomUUID()) };
      void pressTakeBack(ACKNOWLEDGE_WRITE, { nod, takeBack }, settles).then(() => {
        for (const item of nodding) out.current.delete(item.id);
      });
    },
    [nod, takeBack],
  );
}
