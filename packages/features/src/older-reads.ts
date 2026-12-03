/**
 * older-reads.ts -- one surface's read of the page older than what it draws, a page at a time: whether to ask, where the ask stands, and what an answer leaves; the one controller every client's older pages ask by.
 *
 * A surface that draws the newest run of a history, as a transcript, a
 * Manager's chat, a thread's replies, or an Inbox thread's earlier messages,
 * asks for the page below the oldest it draws (`before`, the cursor) as the
 * reader nears it. One ask is out at a time per surface. A second ask of the
 * same subject and cursor is held off while the first is read, so a scroll
 * that fires twice reads once, and once it failed until Try again asks it
 * `again`. An ask of another subject or cursor goes out at once, and an
 * answer to the ask it replaced is heard of no more.
 *
 * What an answer leaves is the caller's, since a page lands differently in
 * each: a page that landed in what the host holds may still be read
 * (`OLDER_READ.READING`), so it is held off until the cursor moves past it;
 * one the caller is done with leaves nothing (`undefined`), so the cursor
 * may be asked again; and one that failed stands failed. A throw is a
 * failure. A transcript's answer is read by `olderAnswerStanding`. It holds
 * no React: each client's hook (the panel's and the iOS app's
 * `use-thread-older.ts`, the iOS app's transcript reads in `use-agent.ts`)
 * keeps one, hands it the host's act to ask by, and draws what it says. The
 * panel's transcript keeps its ask on a mutation, so two surfaces showing
 * one transcript share it, and reads it through `olderAskedHere` and
 * `olderAskHeldOff` alone, as the Manager chat's older pages and thread
 * replies read theirs.
 */

/** Where an older read stands: out, or failed until Try again. */
export const OLDER_READ = {
  READING: "reading",
  FAILED: "failed",
} as const;

export type OlderReadStanding = (typeof OLDER_READ)[keyof typeof OLDER_READ];

/**
 * Whether an ask standing as `standing` holds off another of the same
 * subject and cursor: while it is read, and once it failed until Try again
 * asks it `again`.
 */
export function olderAskHeldOff(standing: OlderReadStanding | undefined, again: boolean): boolean {
  return standing === OLDER_READ.READING || (standing === OLDER_READ.FAILED && !again);
}

/**
 * Where a transcript's older read stands once the host answered it: failed
 * where the service did not answer; still out where the page landed, until
 * the cursor moves past it, so it is never asked twice; and nothing where
 * it did not land, as once the messages moved, so the cursor may be asked
 * again.
 */
export function olderAnswerStanding(
  answer: { readonly landed: boolean } | { readonly failure: unknown },
): OlderReadStanding | undefined {
  if ("failure" in answer) return OLDER_READ.FAILED;

  return answer.landed ? OLDER_READ.READING : undefined;
}

/** A transcript's older read as a client holds it while the host answers: whether it is out, whether the call threw, and the answer once it came. */
interface OlderAsked {
  readonly pending: boolean;
  readonly threw: boolean;
  readonly answer: { readonly landed: boolean } | { readonly failure: unknown } | undefined;
}

/**
 * Where an older read stands as a client holds it, as the panel's
 * mutations do: out while the host has not answered, failed where the call
 * threw, and as its answer says once it came (`olderAnswerStanding`), so a
 * page the service refused offers Try again however the client holds it;
 * nothing before one was asked.
 */
function olderAskedStanding(asked: OlderAsked): OlderReadStanding | undefined {
  if (asked.pending) return OLDER_READ.READING;

  if (asked.threw) return OLDER_READ.FAILED;

  return asked.answer === undefined ? undefined : olderAnswerStanding(asked.answer);
}

/** The read an older ask names: the fields of its subject, such as the agent and the thread, and its cursor. */
export type OlderAskNamed = { readonly [field: string]: string | number | undefined };

/** Whether two asks name the same read: every field of either the same in the other. */
function sameAsk(one: OlderAskNamed, other: OlderAskNamed): boolean {
  const fields = new Set([...Object.keys(one), ...Object.keys(other)]);

  return [...fields].every((field) => one[field] === other[field]);
}

/**
 * Where an older read a client holds stands for what it draws now, `here`
 * the read it would ask now, its subject and the cursor below what it
 * draws: as `olderAskedStanding` says where the ask held, `asked.of`, is
 * that very read; nothing where it is another's, as once the cursor moved
 * past it or the surface turned to another subject, so a Retry drawn
 * always reads the page that failed; and nothing where no cursor stands.
 */
export function olderAskedHere<Ask extends OlderAskNamed>(
  asked: OlderAsked & { readonly of: Ask | undefined },
  here: Ask | undefined,
): OlderReadStanding | undefined {
  if (asked.of === undefined || here === undefined || !sameAsk(asked.of, here)) return undefined;

  return olderAskedStanding(asked);
}

/** The surface's ask: its subject, such as the thread or the agent, the cursor it reads below, and where it stands. */
interface OlderRead<Before> {
  readonly subject: string;
  readonly before: Before;
  readonly standing: OlderReadStanding;
}

/** One surface's older reads. */
export interface OlderReads<Before> {
  /** Asks the page of `subject` below `before` through `read`, unless an ask of it stands held off; `again` is Try again's, which asks one that failed anew. */
  readonly ask: (
    subject: string,
    before: Before,
    again: boolean,
    read: () => Promise<OlderReadStanding | undefined>,
  ) => void;
  /** Where the ask of `subject` below `before` stands; none where nothing is asked of it. */
  readonly standing: (subject: string, before: Before) => OlderReadStanding | undefined;
  /** The cursor an ask of `subject` is being read below; none while none is out. */
  readonly reading: (subject: string) => Before | undefined;
  /** Lets go of the ask, unless it failed, where it no longer asks `subject` below `before`, as once the cursor moved past a page that landed. */
  readonly moved: (subject: string, before: Before | undefined) => void;
  /** The ask now, a new value each time it moves, for a hook to draw by. */
  readonly now: () => OlderRead<Before> | undefined;
  readonly subscribe: (listener: () => void) => () => void;
}

/** A surface's older reads, none asked yet. */
export function olderReads<Before>(): OlderReads<Before> {
  let out: OlderRead<Before> | undefined;
  const listeners = new Set<() => void>();

  const set = (next: OlderRead<Before> | undefined) => {
    out = next;

    for (const listener of listeners) listener();
  };

  const asks = (subject: string, before: Before) =>
    out !== undefined && out.subject === subject && out.before === before;

  return {
    ask: (subject, before, again, read) => {
      // Note that the ask is read off `out`, never a drawn copy, since a second press in the same tick comes before the first is drawn.
      if (asks(subject, before) && olderAskHeldOff(out?.standing, again)) return;
      const asking: OlderRead<Before> = { subject, before, standing: OLDER_READ.READING };
      set(asking);

      const settled = (standing: OlderReadStanding | undefined) => {
        if (out !== asking || standing === asking.standing) return;
        set(standing === undefined ? undefined : { ...asking, standing });
      };

      read().then(settled, () => settled(OLDER_READ.FAILED));
    },
    standing: (subject, before) => (asks(subject, before) ? out?.standing : undefined),
    reading: (subject) =>
      out?.subject === subject && out.standing === OLDER_READ.READING ? out.before : undefined,
    moved: (subject, before) => {
      if (out === undefined || out.standing === OLDER_READ.FAILED) return;

      if (before !== undefined && asks(subject, before)) return;
      set(undefined);
    },
    now: () => out,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
}
