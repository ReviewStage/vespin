import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { type ChatRunMark, chatRunOpens } from "@repo/features/manager-chat-view";

type Grouped = {
  readonly id: string;
  readonly writer: {
    readonly name: string;
    readonly agent: boolean;
    readonly id?: string | undefined;
    readonly via?: { readonly clientId: string } | undefined;
  };
  readonly at: number;
  readonly pending?: boolean | undefined;
  readonly after?: readonly unknown[] | undefined;
  readonly settles?: string | undefined;
};

type Breaks = {
  readonly alone: string | undefined;
  readonly leads: readonly string[];
  readonly asking: string | undefined;
};

function runMark({ writer, at }: Grouped): ChatRunMark {
  return writer.agent
    ? {
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorUserId: null,
        authorHandle: writer.id ?? writer.name,
        createdAt: at,
      }
    : {
        authorKind: MANAGER_CHAT_AUTHOR.PERSON,
        authorUserId: writer.id ?? null,
        authorHandle: writer.name,
        createdAt: at,
        viaClientId: writer.via?.clientId ?? null,
      };
}

function breaksAfter(last: Grouped, breaks: Breaks): boolean {
  return (
    last.id === breaks.alone ||
    last.id === breaks.asking ||
    (last.after?.length ?? 0) > 0 ||
    last.settles !== undefined
  );
}

function breaksBefore(next: Grouped, breaks: Breaks): boolean {
  return (
    next.id === breaks.alone ||
    breaks.leads.includes(next.id) ||
    next.id === breaks.asking ||
    next.settles !== undefined
  );
}

function joins(last: Grouped | undefined, next: Grouped, breaks: Breaks): boolean {
  if (last === undefined) return false;

  if (breaksAfter(last, breaks) || breaksBefore(next, breaks)) return false;

  if (next.at < last.at) return false;

  return (last.pending === true) === (next.pending === true);
}

export function threadRuns<Message extends Grouped>(
  messages: readonly Message[],
  alone?: string | undefined,
  leads: readonly string[] = [],
  asking?: string | undefined,
): readonly (readonly Message[])[] {
  const breaks = { alone, leads, asking };
  const opens = chatRunOpens(messages.map(runMark));
  const runs: Message[][] = [];

  messages.forEach((message, index) => {
    const run = runs.at(-1);

    if (run !== undefined && opens[index] === false && joins(run.at(-1), message, breaks)) {
      run.push(message);
    } else {
      runs.push([message]);
    }
  });

  return runs;
}

export function newestRuns<Message extends { readonly id: string }>(
  runs: readonly (readonly Message[])[],
  least: number,
  holding?: string | undefined,
): readonly (readonly Message[])[] {
  let held = 0;
  let from = runs.length;

  while (from > 0 && held < least) {
    from -= 1;
    held += runs[from]?.length ?? 0;
  }

  const holds = runs.findIndex((run) => run.some((message) => message.id === holding));
  const start = holds === -1 ? from : Math.min(from, holds);

  return start === 0 ? runs : runs.slice(start);
}

export function newLineFrom(
  messages: readonly { readonly id: string }[],
  newFrom: string | undefined,
  gapAfterFirst: boolean,
): string | undefined {
  const [first, second] = messages;
  const unplaced = newFrom === first?.id || (gapAfterFirst && newFrom === second?.id);

  return unplaced ? undefined : newFrom;
}
