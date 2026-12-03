import type { Failure } from "@repo/features/failure-remedy";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { VERB } from "@repo/features/words";
import { MessageFailedMark, MessageNotSent } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { failureShown } from "../failure-report.js";
import { refusedAtLimit, SENT_LINE_STATE } from "./agent-model.js";
import { sameNotes, sameSet, useKept, useSteady } from "./kept-draws.js";
import type { HeldComposer } from "./use-agent-composer.js";

/**
 * undelivered-mark.tsx -- the red alert beside a line the developer sent that did not go, and the "Not delivered" its time is led by, as a chat app marks a message that did not go: refused for now, its menu offers Retry, Edit, and Delete; refused for good, it says why.
 *
 * A message refused for now stays in the transcript where it went rather
 * than coming back into the box (`use-agent-composer.ts`), its bubble faded,
 * a red alert at its side (`MessageFailedMark`), and its time led by "Not
 * delivered" in the danger tone (`MessageLine`'s `status`), so one glyph and
 * one word say it without a row of buttons under every such line. The
 * alert's menu is headed by why it did not go and offers Retry, which sends
 * it again as the newest line, Edit, which takes its words back into the
 * box, and Delete, each on that line alone, as a chat app's do. A line
 * refused for now outlasts a reload and a relaunch, its words and why kept
 * for the account that sent it (`failed-lines.ts`), so its mark is drawn
 * again where it went, Retry still sending it under its key. A message
 * to an agent whose session has ended is refused for good, and its box
 * closes on it: its line is marked the same way, its menu saying why with
 * nothing to press, since Continue in new agent carries its words on. The
 * line the plan's usage limit refused says so in the composer's words for
 * it ("Usage limit reached · Resets …") where the others say "Not delivered".
 * The line marked so fades its bubble and its files (`useLineMarked`,
 * `tasks.css`'s `.is-user[data-undelivered]`). The tab hands its transcript
 * the lines so marked (`SentLineMarks`), by the id each was drawn under, and
 * the lines still on their way, whose files are drawn going up.
 *
 * A Manager's chat is drawn as a team channel, so a line of its that did
 * not go is marked as a channel marks one rather than as a bubble is
 * (`NotSentLine`): its words faded and, under them, a red alert and "Not
 * sent", why it did not go, and Try again and Delete in words beside it, so
 * nothing has to be opened to see it or mend it.
 */

/** What a line that did not go says, on its time line and as its alert's name. */
const UNDELIVERED_WORDS = "Not delivered";

/** What a channel's line that did not go says under its words, as a team channel says it. */
const NOT_SENT_WORDS = "Not sent";

/** The acts a line refused for now offers, in its alert's menu. */
const ACT_WORDS = { EDIT: "Edit", DELETE: "Delete" } as const;

/** The lines of a transcript that did not go, by the id each was drawn under, why, and the acts on one refused for now. */
interface SentLineMarks {
  /** The lines the agent refused for good. */
  readonly undelivered: ReadonlySet<string>;
  /** Why the agent refused them for good, the box's own reason as it closed; none while it takes messages. */
  readonly closed: string | undefined;
  /** The lines refused for now, each offering Retry, Edit, and Delete, or Delete alone while the agent is archived. */
  readonly unsent: ReadonlySet<string>;
  /** Why each line refused for now did not go, by its id, with the refusal that said so. */
  readonly notes: ReadonlyMap<string, Failure & { readonly cause?: unknown }>;
  /** The lines on their way, whose row has not been read back yet. */
  readonly sending: ReadonlySet<string>;
  /** Sends the line again, and puts its words back in the box; none while the agent is archived and takes no message. */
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

/** What a line that did not go is reported under where it holds no refusal of its own: its condition, as its code, one for each line. */
interface LineCause {
  readonly code: typeof FAILURE_CONDITION.REFUSED | typeof FAILURE_CONDITION.NOT_KEPT;
}

/**
 * Each line's cause by its id, refused for good or for now, so a line that
 * did not go is a failure of its own and two such lines are two, while one
 * line drawn again is the same.
 */
const LINE_CAUSES = {
  [FAILURE_CONDITION.REFUSED]: new Map<string, LineCause>(),
  [FAILURE_CONDITION.NOT_KEPT]: new Map<string, LineCause>(),
} as const;

/** The cause the line drawn under `messageId` is reported under, kept for it. */
function lineCause(messageId: string, code: LineCause["code"]): LineCause {
  const kept = LINE_CAUSES[code].get(messageId);

  if (kept !== undefined) return kept;
  const made = { code };
  LINE_CAUSES[code].set(messageId, made);

  return made;
}

/** Hands an agent's transcript the lines that did not go. */
export const UndeliveredLines = MarksContext.Provider;

/**
 * The lines of the box's that did not go, or are still on their way, as
 * `UndeliveredLines` hands them on, each set and door kept from draw to draw
 * while what it says is unchanged, so a page that moved none of them draws
 * no message again.
 */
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
      // Note that an archived agent takes no message, so a line refused before it was archived is only deleted.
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

/** The ids of the lines the agent refused for good, none of which is the brief its transcript opens on. */
export function useUndeliveredLines(): ReadonlySet<string> {
  return useContext(MarksContext).undelivered;
}

/** The ids of the lines refused for now that keep their words. */
export function useUnsentLines(): ReadonlySet<string> {
  return useContext(MarksContext).unsent;
}

/** Whether the line drawn under `messageId` is still on its way. */
export function useLineSending(messageId: string): boolean {
  return useContext(MarksContext).sending.has(messageId);
}

/** Whether the line drawn under `messageId` did not go, which its mark says beside it and its bubble wears faded. */
export function useLineMarked(messageId: string): boolean {
  const marks = useContext(MarksContext);

  return marks.undelivered.has(messageId) || marks.unsent.has(messageId);
}

/** What a line that did not go says: the plan's limit's own words where its limit refused it for now, "Not delivered" otherwise. */
function undeliveredWords(marks: SentLineMarks, messageId: string): string {
  const note = marks.unsent.has(messageId) ? marks.notes.get(messageId) : undefined;

  return note !== undefined && refusedAtLimit(note.cause) ? note.text : UNDELIVERED_WORDS;
}

/** What the time under a line that did not go is led by; nothing under any other. */
export function useLineStatus(messageId: string): string | undefined {
  const marks = useContext(MarksContext);

  return useLineMarked(messageId) ? undeliveredWords(marks, messageId) : undefined;
}

/** The red alert beside a line that did not go, its menu saying why and offering what mends it; nothing beside any other. */
export function UndeliveredMark({ messageId }: { messageId: string }): ReactNode {
  const marks = useContext(MarksContext);

  if (marks.undelivered.has(messageId)) {
    return (
      <MessageFailedMark
        label={UNDELIVERED_WORDS}
        reason={marks.closed ?? UNDELIVERED_WORDS}
        groups={[]}
        failure={failureShown({
          surface: FAILURE_SURFACE.AGENT_SEND,
          cause: lineCause(messageId, FAILURE_CONDITION.REFUSED),
          refused: true,
        })}
      />
    );
  }

  if (!marks.unsent.has(messageId)) return null;
  const { retry, takeBack } = marks;

  return (
    <MessageFailedMark
      label={undeliveredWords(marks, messageId)}
      reason={marks.notes.get(messageId)?.text ?? UNDELIVERED_WORDS}
      groups={[
        ...(retry === undefined || takeBack === undefined
          ? []
          : [
              [
                { label: VERB.TRY_AGAIN, icon: <GLYPH.RETRY />, onSelect: () => retry(messageId) },
                {
                  label: ACT_WORDS.EDIT,
                  icon: <GLYPH.RENAME />,
                  onSelect: () => takeBack(messageId),
                },
              ],
            ]),
        [
          {
            label: ACT_WORDS.DELETE,
            icon: <GLYPH.DELETE />,
            danger: true,
            onSelect: () => marks.drop(messageId),
          },
        ],
      ]}
      failure={failureShown({
        surface: FAILURE_SURFACE.AGENT_SEND,
        // Note that the line is reported under the refusal it holds, so one the service worded, as its plan's limit, is reported as refused and opens no issue.
        cause:
          marks.notes.get(messageId)?.cause ?? lineCause(messageId, FAILURE_CONDITION.NOT_KEPT),
      })}
    />
  );
}

/**
 * The line under a channel's message that did not go, its words faded
 * beside it (`ChannelMessage`'s `faded`): "Not sent" and why, or the plan's
 * limit's own words, with Try again and Delete in words, Delete alone while the
 * agent is archived; refused for good, "Not sent" and why, with nothing to
 * press.
 */
export function NotSentLine({ messageId }: { messageId: string }): ReactNode {
  const marks = useContext(MarksContext);

  if (marks.undelivered.has(messageId)) {
    return (
      <MessageNotSent
        label={NOT_SENT_WORDS}
        reason={marks.closed ?? NOT_SENT_WORDS}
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
      label={limited ? note.text : NOT_SENT_WORDS}
      reason={note?.text ?? NOT_SENT_WORDS}
      acts={[
        ...(retry === undefined
          ? []
          : [{ label: VERB.TRY_AGAIN, onPress: () => retry(messageId) }]),
        { label: ACT_WORDS.DELETE, onPress: () => marks.drop(messageId) },
      ]}
      failure={failureShown({
        surface: FAILURE_SURFACE.AGENT_SEND,
        // Note that the line is reported under the refusal it holds, as its alert's is.
        cause: note?.cause ?? lineCause(messageId, FAILURE_CONDITION.NOT_KEPT),
      })}
    />
  );
}
