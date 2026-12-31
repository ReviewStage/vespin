import { messageFailureWords } from "@repo/features/agent-refusal-words";
import {
  AGENT_CALL_FAILURE,
  type AgentCallFailure,
  type AgentInboxAnsweredView,
} from "@repo/features/agent-view";
import { RESOLVE } from "@repo/features/inbox-ask-words";
import type { InboxFields } from "@repo/features/inbox-digest";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import {
  closedNote,
  NOT_RESOLVED,
  RESOLVE_UNTAKEN,
  RESOLVED_ONE,
  resolvedWords,
  TOOK_BACK,
  type TookBack,
  type UntakenWords,
  untakenSaid,
} from "@repo/features/inbox-write-words";
import { FAILURE_SURFACE, type FailureSurface } from "@repo/features/shown-failure";
import { VERB } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import type { PortActKind } from "@repo/host/contract";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { GLYPH } from "@repo/ui/icons";
import { useCallback, useRef } from "react";
import { type ActResult, type ActVariables, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import type { MenuAction } from "../desktop/action-menu.js";
import { refusalCause } from "../failure-report.js";
import { useMutationCalls } from "../mutation-calls.js";
import type { ShortcutSubject } from "../shortcut-target.js";
import { inboxItemChip } from "../toast-chip.js";
import {
  pressTakeBack,
  type TakeBackActRefusal,
  type TakeBackUndoRefusal,
  type TakeBackWrite,
} from "../undo-stack.js";

const unreached = unreachedAs(AGENT_CALL_FAILURE.UNANSWERED);

function refusalWords(answer: InboxAnswer): string | undefined {
  if ("failure" in answer) return messageFailureWords(answer.failure);

  return answer.taken ? undefined : NOT_RESOLVED[answer.item.status];
}

export type InboxResolver = (
  items: readonly InboxFields[],
  words?: string,
  onReopened?: () => void,
) => void;

export type Send<Kind extends PortActKind> = (
  variables: ActVariables<Kind>,
) => Promise<ActResult<Kind>>;

export type TakeBackDoor = Send<typeof ACT_KIND.AGENTS_INBOX_TAKE_BACK>;

interface ResolveDoors {
  readonly close: Send<typeof ACT_KIND.AGENTS_INBOX_CLOSE>;
  readonly takeBack: TakeBackDoor;
}

export interface Settles {
  readonly items: readonly InboxFields[];
  readonly keys: readonly string[];
  readonly words?: string | undefined;
}

export type InboxAnswer = AgentInboxAnsweredView | { readonly failure: AgentCallFailure };

export function tookBack(
  takeBack: TakeBackDoor,
  { items, keys }: Settles,
): Promise<readonly TookBack[]> {
  return Promise.all(
    items.map((item, at) =>
      takeBack({ itemId: item.id, clientKey: keys[at] ?? "" }).then(
        (answer): TookBack => ("failure" in answer ? TOOK_BACK.UNREACHED : answer.outcome),
        (): TookBack => TOOK_BACK.UNREACHED,
      ),
    ),
  );
}

export function untakenSettles(
  { items, keys }: Settles,
  answers: readonly TookBack[],
  words: UntakenWords,
  surface: FailureSurface,
): TakeBackUndoRefusal<Settles> | undefined {
  const missed = <Item,>(_: Item, at: number) => answers[at] === TOOK_BACK.UNREACHED;

  if (answers.some((answer) => answer === TOOK_BACK.UNREACHED)) {
    return {
      words: words.unreached,
      failure: { surface, cause: words.unreached },
      retry: {
        label: VERB.TRY_AGAIN,
        change: { items: items.filter(missed), keys: keys.filter(missed) },
      },
    };
  }

  const said = untakenSaid(answers, words);

  return said === undefined
    ? undefined
    : { words: said, failure: { surface, cause: said, refused: true } };
}

export function refusedSettles(
  { items }: Settles,
  answers: readonly InboxAnswer[],
  words: (answer: InboxAnswer) => string | undefined,
  note: (landed: number, refused: number) => string,
  surface: FailureSurface,
): TakeBackActRefusal | undefined {
  const refused = answers.flatMap((answer, at) => {
    const said = words(answer);
    const item = items[at];

    return said === undefined || item === undefined ? [] : [{ said, answer, item }];
  });

  const first = refused.find((each) => "failure" in each.answer) ?? refused[0];

  if (first === undefined) return undefined;

  const { answer } = first;

  return {
    whole: answers.every((each) => !("failure" in each) && !each.taken),
    words: items.length === 1 ? first.said : note(items.length - refused.length, refused.length),
    failure: {
      surface,
      cause: "failure" in answer ? answer : refusalCause(answer.item.status),
      about: { inboxItemId: first.item.id, agentId: first.item.agentId },
      ...("failure" in answer ? undefined : { refused: true }),
    },
  };
}

const RESOLVE_WRITE = {
  words: ({ items, words }) => words ?? (items.length === 1 ? RESOLVED_ONE : resolvedWords(items)),
  chip: ({ items }) => inboxItemChip(items),
  act: ({ close }, { items, keys }) =>
    Promise.all(
      items.map((item, at) =>
        close({
          itemId: item.id,
          revision: item.revision,
          clientKey: keys[at] ?? "",
        }).catch(unreached),
      ),
    ),
  undo: ({ takeBack }, settles) => tookBack(takeBack, settles),
  refused: (resolving, answers) =>
    refusedSettles(resolving, answers, refusalWords, closedNote, FAILURE_SURFACE.INBOX_CLOSE),
  unheld: (resolving, answers) =>
    untakenSettles(resolving, answers, RESOLVE_UNTAKEN, FAILURE_SURFACE.INBOX_CLOSE),
} satisfies TakeBackWrite<ResolveDoors, Settles, readonly InboxAnswer[], readonly TookBack[]>;

export function useInboxResolver(): InboxResolver {
  const { mutateAsync: close } = useMutationCalls(actMutation(ACT_KIND.AGENTS_INBOX_CLOSE));
  const { mutateAsync: takeBack } = useMutationCalls(actMutation(ACT_KIND.AGENTS_INBOX_TAKE_BACK));
  const out = useRef(new Map<string, Set<() => void>>());

  return useCallback(
    (items: readonly InboxFields[], words?: string, onReopened?: () => void) => {
      const open = items.filter((item) => item.status === INBOX_STATUS.OPEN);
      const reopening = onReopened === undefined ? [] : [onReopened];

      for (const item of open) for (const each of reopening) out.current.get(item.id)?.add(each);
      const fresh = open.filter((item) => !out.current.has(item.id));

      if (fresh.length === 0) return;

      for (const item of fresh) out.current.set(item.id, new Set(reopening));
      const resolving = { items: fresh, keys: fresh.map(() => crypto.randomUUID()), words };

      const reopen: TakeBackDoor = async (asked) => {
        const answer = await takeBack(asked);

        if (!("failure" in answer) && answer.outcome === TOOK_BACK.TAKEN) onReopened?.();

        return answer;
      };

      void pressTakeBack(RESOLVE_WRITE, { close, takeBack: reopen }, resolving).then((refused) => {
        const waiting = new Set(fresh.flatMap((item) => [...(out.current.get(item.id) ?? [])]));

        for (const item of fresh) out.current.delete(item.id);

        if (refused) for (const each of waiting) each();
      });
    },
    [close, takeBack],
  );
}

export function resolveAction(
  items: readonly InboxFields[],
  onResolve: InboxResolver | undefined,
  subject?: ShortcutSubject | undefined,
): MenuAction | undefined {
  return onResolve === undefined || !items.some((item) => item.status === INBOX_STATUS.OPEN)
    ? undefined
    : {
        label: RESOLVE,
        icon: <GLYPH.RESOLVED />,
        onSelect: () => onResolve(items),
        ...(subject === undefined ? undefined : { command: APP_COMMAND.RESOLVE, subject }),
      };
}
