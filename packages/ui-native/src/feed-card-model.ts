import { MANAGER_THREAD_REPLIES_SHOWN } from "@repo/features/manager-threads-live";
import {
  type NewLine,
  type NewLineMessage,
  type NewLineThread,
  newLineAt,
} from "@repo/features/new-line-model";

export const FEED_REPLIES_SHOWN = MANAGER_THREAD_REPLIES_SHOWN;

export interface FeedThread<Message extends NewLineMessage> extends NewLineThread {
  readonly root: Message | undefined;
  readonly replies: readonly Message[];
}

export interface FeedCardBody<Message> {
  readonly root: Message | undefined;
  readonly earlier: number | undefined;
  readonly replies: readonly Message[];
  readonly newAt: number | undefined;
}

export function feedCardBody<Message extends NewLineMessage>(
  thread: FeedThread<Message>,
  line: NewLine,
  shown: readonly Message[] = thread.replies.slice(-FEED_REPLIES_SHOWN),
): FeedCardBody<Message> {
  return {
    root: thread.root,
    earlier:
      thread.replyCount === undefined ? undefined : Math.max(0, thread.replyCount - shown.length),
    replies: shown,
    newAt: newLineAt(shown, line),
  };
}

export const FEED_FOOT = { PRESS: "press", BOX: "box" } as const;

export type FeedFoot = (typeof FEED_FOOT)[keyof typeof FEED_FOOT];

export interface FeedFootStanding {
  readonly onScreen: boolean;
  readonly elsewhere: boolean;
}

export function feedFootOf(standing: FeedFootStanding): FeedFoot {
  return standing.onScreen && !standing.elsewhere ? FEED_FOOT.BOX : FEED_FOOT.PRESS;
}

interface KeyedRow {
  readonly key: string;
}

export function rowsHoldingField<Row extends KeyedRow>(
  drawn: readonly Row[],
  next: readonly Row[],
  holding: string | undefined,
): readonly Row[] {
  if (holding === undefined || next.some((row) => row.key === holding)) return next;
  const at = drawn.findIndex((row) => row.key === holding);
  const held = drawn[at];

  if (held === undefined) return next;
  const staying = new Set(next.map((row) => row.key));
  const before = drawn.slice(0, at).findLast((row) => staying.has(row.key));
  const place = before === undefined ? 0 : next.findIndex((row) => row.key === before.key) + 1;

  return [...next.slice(0, place), held, ...next.slice(place)];
}
