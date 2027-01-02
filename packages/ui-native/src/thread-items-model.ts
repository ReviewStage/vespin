import { PENDING_WORD } from "@repo/features/pending-review";
import { sinceHeard } from "@repo/features/time-format";
import { type WriteVia, writeViaWords } from "@repo/features/write-via";
import { newLineFrom, threadRuns } from "./thread-group-model.js";
import { SPACE, SPACE_OFF_GRID } from "./tokens/space.js";

const PAGE_GAP = SPACE_OFF_GRID.S7;

export const THREAD_ITEM = {
  MESSAGE: "message",
  EVENT: "event",
  ASK: "ask",
  NEW: "new",
  REPLIES: "replies",
  OLDER: "older",
} as const;

export const THREAD_ASK_KEY = "thread-ask";

export const THREAD_NEW_KEY = "thread-new";

export const THREAD_OLDER_KEY = "thread-older";

const THREAD_REPLIES_KEY = "thread-replies";

interface Happened {
  readonly key: string;
}

function eventKey({ key }: Happened): string {
  return `${THREAD_ITEM.EVENT}:${key}`;
}

type Said = Omit<Parameters<typeof threadRuns>[0][number], "after">;

export type ThreadItem<Message, Event> = { readonly key: string; readonly gap: number } & (
  | {
      readonly kind: typeof THREAD_ITEM.MESSAGE;
      readonly message: Message;
      readonly opens: boolean;
    }
  | { readonly kind: typeof THREAD_ITEM.EVENT; readonly event: Event }
  | { readonly kind: typeof THREAD_ITEM.ASK }
  | { readonly kind: typeof THREAD_ITEM.NEW }
  | { readonly kind: typeof THREAD_ITEM.REPLIES }
  | { readonly kind: typeof THREAD_ITEM.OLDER }
);

export function threadItems<Message extends Said, Event extends Happened>({
  opening = [],
  messages,
  root,
  leads,
  askingId,
  asksAtEnd,
  repliesUnder,
  older,
  newFrom,
}: {
  readonly opening?: readonly Event[] | undefined;
  readonly messages: readonly (Message & { readonly after?: readonly Event[] | undefined })[];
  readonly root: string | undefined;
  readonly leads: readonly (string | undefined)[];
  readonly askingId: string | undefined;
  readonly asksAtEnd: boolean;
  readonly repliesUnder: string | undefined;
  readonly older: boolean;
  readonly newFrom: string | undefined;
}): readonly ThreadItem<Message, Event>[] {
  const divided = newLineFrom(messages, newFrom, older);

  const runs = threadRuns(
    messages,
    root,
    [...leads, newFrom].filter((lead) => lead !== undefined),
    askingId,
  );

  const ask = { kind: THREAD_ITEM.ASK, key: THREAD_ASK_KEY, gap: PAGE_GAP } as const;

  const said = runs.flatMap((run): readonly ThreadItem<Message, Event>[] => {
    const first = run[0]?.id;

    return [
      ...(first !== undefined && first === divided
        ? [{ kind: THREAD_ITEM.NEW, key: THREAD_NEW_KEY, gap: PAGE_GAP } as const]
        : []),
      ...run.flatMap((message, index) => [
        {
          kind: THREAD_ITEM.MESSAGE,
          key: message.id,
          gap: index === 0 ? PAGE_GAP : SPACE.S2,
          message,
          opens: index === 0,
        } as const,
        ...(message.after ?? []).map(
          (event) =>
            ({ kind: THREAD_ITEM.EVENT, key: eventKey(event), gap: PAGE_GAP, event }) as const,
        ),
      ]),
      ...(!asksAtEnd && first !== undefined && first === askingId ? [ask] : []),
      ...(first !== undefined && first === repliesUnder
        ? [{ kind: THREAD_ITEM.REPLIES, key: THREAD_REPLIES_KEY, gap: PAGE_GAP } as const]
        : []),
      ...(older && first !== undefined && first === root
        ? [{ kind: THREAD_ITEM.OLDER, key: THREAD_OLDER_KEY, gap: PAGE_GAP } as const]
        : []),
    ];
  });

  return [
    ...opening.map(
      (event) => ({ kind: THREAD_ITEM.EVENT, key: eventKey(event), gap: PAGE_GAP, event }) as const,
    ),
    ...said,
    ...(asksAtEnd && askingId !== undefined ? [ask] : []),
  ];
}

export function eventLine(did: string): string {
  return `${did.charAt(0).toUpperCase()}${did.slice(1)}`;
}

export function eventWords(did: string, reason: string | undefined): string {
  const line = eventLine(did);

  return reason === undefined || reason.trim() === "" ? line : `${line}\n${reason}`;
}

export function messageHeadHeard(
  {
    writer,
    pending,
    at,
  }: {
    readonly writer: {
      readonly name: string;
      readonly agent: boolean;
      readonly via?: WriteVia | undefined;
    };
    readonly pending?: boolean | undefined;
    readonly at: number | undefined;
  },
  now: number,
): string {
  const who = `${writer.name}${writeViaWords(writer.agent ? undefined : writer.via)}`;

  return [
    who,
    ...(pending === true ? [PENDING_WORD] : []),
    ...(at === undefined ? [] : [sinceHeard(at, now)]),
  ].join(", ");
}
