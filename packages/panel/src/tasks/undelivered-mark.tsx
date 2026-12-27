import type { Failure } from "@repo/features/failure-remedy";
import { UNDELIVERED_WORDS } from "@repo/features/inbox-undelivered";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { VERB } from "@repo/features/words";
import { MessageNotSent } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import type { MenuAction } from "../desktop/action-menu.js";
import { failureShown } from "../failure-report.js";
import { refusedAtLimit, SENT_LINE_STATE } from "./agent-model.js";
import { sameNotes, sameSet, useKept, useSteady } from "./kept-draws.js";
import type { HeldComposer } from "./use-agent-composer.js";

interface SentLineMarks {
  readonly undelivered: ReadonlySet<string>;
  readonly closed: string | undefined;
  readonly unsent: ReadonlySet<string>;
  readonly notes: ReadonlyMap<string, Failure & { readonly cause?: unknown }>;
  readonly sending: ReadonlySet<string>;
  readonly retry: ((id: string) => void) | undefined;
  readonly takeBack: ((id: string) => void) | undefined;
  readonly drop: (id: string) => void;
}

const NO_MARKS: SentLineMarks = {
  undelivered: new Set(),
  closed: undefined,
  unsent: new Set(),
  notes: new Map(),
  sending: new Set(),
  retry: () => undefined,
  takeBack: () => undefined,
  drop: () => undefined,
};

const MarksContext = createContext<SentLineMarks>(NO_MARKS);

interface LineCause {
  readonly code: typeof FAILURE_CONDITION.REFUSED | typeof FAILURE_CONDITION.NOT_KEPT;
}

const LINE_CAUSES = {
  [FAILURE_CONDITION.REFUSED]: new Map<string, LineCause>(),
  [FAILURE_CONDITION.NOT_KEPT]: new Map<string, LineCause>(),
} as const;

function lineCause(messageId: string, code: LineCause["code"]): LineCause {
  const kept = LINE_CAUSES[code].get(messageId);

  if (kept !== undefined) return kept;
  const made = { code };
  LINE_CAUSES[code].set(messageId, made);

  return made;
}

export const UndeliveredLines = MarksContext.Provider;

export function useSentLineMarks(
  composer: Pick<
    HeldComposer,
    "sent" | "closed" | "retryLine" | "takeBackLine" | "dropLine" | "failedNotes"
  >,
  archived: boolean,
): SentLineMarks {
  const undelivered = useKept(
    new Set(
      composer.sent
        .filter((line) => line.state === SENT_LINE_STATE.UNDELIVERED)
        .map((line) => line.id),
    ),
    sameSet,
  );

  const unsent = useKept(
    new Set(
      composer.sent.filter((line) => line.state === SENT_LINE_STATE.FAILED).map((line) => line.id),
    ),
    sameSet,
  );

  const sending = useKept(
    new Set(
      composer.sent.filter((line) => line.state === SENT_LINE_STATE.PENDING).map((line) => line.id),
    ),
    sameSet,
  );

  const retryLine = useSteady(composer.retryLine);
  const takeBackLine = useSteady(composer.takeBackLine);
  const dropLine = useSteady(composer.dropLine);
  const failedNotes = useKept(composer.failedNotes, sameNotes);

  return useMemo(
    () => ({
      undelivered,
      closed: composer.closed,
      unsent,
      notes: failedNotes,
      sending,
      retry: !archived ? (id: string) => retryLine?.(id) : undefined,
      takeBack: !archived ? (id: string) => takeBackLine?.(id) : undefined,
      drop: (id: string) => dropLine?.(id),
    }),
    [
      undelivered,
      composer.closed,
      unsent,
      failedNotes,
      sending,
      retryLine,
      takeBackLine,
      dropLine,
      archived,
    ],
  );
}

export function useUndeliveredLines(): ReadonlySet<string> {
  return useContext(MarksContext).undelivered;
}

export function useUnsentLines(): ReadonlySet<string> {
  return useContext(MarksContext).unsent;
}

export function useLineSending(messageId: string): boolean {
  return useContext(MarksContext).sending.has(messageId);
}

interface LineRemedies {
  readonly send?: MenuAction | undefined;
  readonly onEdit?: (() => void) | undefined;
  readonly discard?: MenuAction | undefined;
}

export function useLineRemedies(messageId: string): LineRemedies {
  const marks = useContext(MarksContext);

  if (!marks.unsent.has(messageId)) return {};
  const { retry, takeBack } = marks;

  return {
    send:
      retry === undefined
        ? undefined
        : {
            label: VERB.TRY_AGAIN,
            icon: <GLYPH.RETRY aria-hidden="true" />,
            onSelect: () => retry(messageId),
          },
    onEdit: takeBack === undefined ? undefined : () => takeBack(messageId),
    discard: {
      label: UNDELIVERED_WORDS.DELETE,
      icon: <GLYPH.DELETE aria-hidden="true" />,
      danger: true,
      onSelect: () => marks.drop(messageId),
    },
  };
}

export function useLineMarked(messageId: string): boolean {
  const marks = useContext(MarksContext);

  return marks.undelivered.has(messageId) || marks.unsent.has(messageId);
}

export function NotSentLine({ messageId }: { messageId: string }): ReactNode {
  const marks = useContext(MarksContext);

  if (marks.undelivered.has(messageId)) {
    return (
      <MessageNotSent
        label={UNDELIVERED_WORDS.NOT_SENT}
        reason={marks.closed ?? UNDELIVERED_WORDS.NOT_SENT}
        acts={[]}
        failure={failureShown({
          surface: FAILURE_SURFACE.AGENT_SEND,
          cause: lineCause(messageId, FAILURE_CONDITION.REFUSED),
          refused: true,
        })}
      />
    );
  }

  if (!marks.unsent.has(messageId)) return null;
  const { retry } = marks;
  const note = marks.notes.get(messageId);
  const limited = note !== undefined && refusedAtLimit(note.cause);

  return (
    <MessageNotSent
      label={limited ? note.text : UNDELIVERED_WORDS.NOT_SENT}
      reason={note?.text ?? UNDELIVERED_WORDS.NOT_SENT}
      acts={[
        ...(retry === undefined
          ? []
          : [{ label: VERB.TRY_AGAIN, onPress: () => retry(messageId) }]),
        { label: UNDELIVERED_WORDS.DELETE, onPress: () => marks.drop(messageId) },
      ]}
      failure={failureShown({
        surface: FAILURE_SURFACE.AGENT_SEND,
        cause: note?.cause ?? lineCause(messageId, FAILURE_CONDITION.NOT_KEPT),
      })}
    />
  );
}
