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
