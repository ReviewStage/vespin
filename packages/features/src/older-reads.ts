export const OLDER_READ = {
  READING: "reading",
  FAILED: "failed",
} as const;

export type OlderReadStanding = (typeof OLDER_READ)[keyof typeof OLDER_READ];

export function olderAskHeldOff(standing: OlderReadStanding | undefined, again: boolean): boolean {
  return standing === OLDER_READ.READING || (standing === OLDER_READ.FAILED && !again);
}

export function olderAnswerStanding(
  answer: { readonly landed: boolean } | { readonly failure: unknown },
): OlderReadStanding | undefined {
  if ("failure" in answer) return OLDER_READ.FAILED;

  return answer.landed ? OLDER_READ.READING : undefined;
}

interface OlderAsked {
  readonly pending: boolean;
  readonly threw: boolean;
  readonly answer: { readonly landed: boolean } | { readonly failure: unknown } | undefined;
}

function olderAskedStanding(asked: OlderAsked): OlderReadStanding | undefined {
  if (asked.pending) return OLDER_READ.READING;

  if (asked.threw) return OLDER_READ.FAILED;

  return asked.answer === undefined ? undefined : olderAnswerStanding(asked.answer);
}

export type OlderAskNamed = { readonly [field: string]: string | number | undefined };

function sameAsk(one: OlderAskNamed, other: OlderAskNamed): boolean {
  const fields = new Set([...Object.keys(one), ...Object.keys(other)]);

  return [...fields].every((field) => one[field] === other[field]);
}

export function olderAskedHere<Ask extends OlderAskNamed>(
  asked: OlderAsked & { readonly of: Ask | undefined },
  here: Ask | undefined,
): OlderReadStanding | undefined {
  if (asked.of === undefined || here === undefined || !sameAsk(asked.of, here)) return undefined;

  return olderAskedStanding(asked);
}

interface OlderRead<Before> {
  readonly subject: string;
  readonly before: Before;
  readonly standing: OlderReadStanding;
}

export interface OlderReads<Before> {
  readonly ask: (
    subject: string,
    before: Before,
    again: boolean,
    read: () => Promise<OlderReadStanding | undefined>,
  ) => void;
  readonly standing: (subject: string, before: Before) => OlderReadStanding | undefined;
  readonly reading: (subject: string) => Before | undefined;
  readonly moved: (subject: string, before: Before | undefined) => void;
  readonly now: () => OlderRead<Before> | undefined;
  readonly subscribe: (listener: () => void) => () => void;
}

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
