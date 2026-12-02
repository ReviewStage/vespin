import { answeredDraft, answerOf, type InboxDraft } from "./inbox-draft.js";
import { type InboxKnownAsk, knownAsk } from "./inbox-list-model.js";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  type InboxAsk,
  type InboxMessage,
  type InboxReadAsk,
} from "./inbox-wire.js";

export interface InboxAnsweredAsk {
  readonly ask: InboxKnownAsk;
  readonly draft: InboxDraft;
  readonly stamped: boolean;
}

export function askHasControls(ask: InboxAsk): boolean {
  return ask.type !== INBOX_ASK.ANSWER || ask.fields !== undefined;
}

export function inboxAnsweredAsks(
  thread: readonly InboxMessage[],
  askedBefore: ReadonlyMap<string, InboxReadAsk> = new Map(),
): ReadonlyMap<string, InboxAnsweredAsk> {
  const byId = new Map(thread.map((message) => [message.id, message]));

  return new Map(
    thread.flatMap((message): (readonly [string, InboxAnsweredAsk])[] => {
      const answers = message.answers;

      const ask =
        answers === undefined
          ? undefined
          : (byId.get(answers.ask)?.ask ?? askedBefore.get(answers.ask));

      if (answers === undefined || ask === undefined || !knownAsk(ask) || !askHasControls(ask)) {
        return [];
      }

      return [
        [
          message.id,
          { ask, draft: answeredDraft(ask, answers), stamped: ask.type === INBOX_ASK.DO },
        ],
      ];
    }),
  );
}

export function inboxAnsweredMarks(thread: readonly InboxMessage[]): ReadonlySet<string> {
  return new Set(
    thread.flatMap((message) => {
      const ask = message.ask;

      if (ask?.status !== INBOX_ASK_STATUS.ANSWERED) return [];

      const replied = answerOf(thread, message.id)?.answers !== undefined;

      return !replied || (knownAsk(ask) && !askHasControls(ask)) ? [message.id] : [];
    }),
  );
}

export function inboxHeldAsks(thread: readonly InboxMessage[]): ReadonlyMap<string, InboxKnownAsk> {
  return new Map(
    thread.flatMap((message): (readonly [string, InboxKnownAsk])[] => {
      const ask = message.ask;

      if (ask === undefined || !knownAsk(ask) || !askHasControls(ask)) return [];

      if (ask.status !== INBOX_ASK_STATUS.WITHDRAWN && ask.status !== INBOX_ASK_STATUS.REPLACED) {
        return [];
      }

      return ask.type === INBOX_ASK.DO && ask.steps.length === 0 ? [] : [[message.id, ask]];
    }),
  );
}
