import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { LaterLiveRow } from "@repo/features/later-live";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { APP_SETTING_DEFAULTS, SOUND_WHEN } from "@repo/settings";
import { Duration, Effect, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import {
  type AgentNotice,
  AgentNoticeDoors,
  createAgentNotices,
  type LaterHeld,
  NOTICE_KIND,
} from "./agent-notices.js";

const DUE_IN = Duration.minutes(1);

function laterRow(id: string, remindAt: number): LaterLiveRow {
  return {
    id,
    subject: {
      kind: LATER_SUBJECT.MESSAGE,
      messageId: `message-${id}`,
      agentId: "agent-1",
      chatId: null,
      threadRoot: null,
      itemId: `item-${id}`,
      taskId: "task-1",
      title: "Ship the release",
      authorUserId: null,
      authorName: "Release manager",
      preview: `Check **${id}** again`,
      sentAt: 0,
    },
    savedAt: 0,
    remindAt,
    completedAt: null,
  };
}

const settle = Effect.repeat(Effect.yieldNow, { times: 20 });

function launched(posted: AgentNotice[], opened: LinkDestination[]) {
  return Effect.gen(function* () {
    const later = yield* Queue.unbounded<LaterHeld | undefined>();
    yield* createAgentNotices({
      onUnseenChanged: () => undefined,
      onPanelFocusChanged: () => () => undefined,
      signedInAs: () => "reader@example.com",
      accountId: () => "reader",
      onAccountChanged: () => () => undefined,
      followAccountInbox: () => Stream.never,
      accounts: Stream.never,
      onInboxChanged: () => undefined,
      inboxFeed: Stream.never,
      later: Stream.fromQueue(later),
      sound: () => ({
        when: SOUND_WHEN.OFF,
        sound: APP_SETTING_DEFAULTS.completionSound,
        askSound: APP_SETTING_DEFAULTS.askSound,
      }),
      notify: () => true,
      taskName: () => undefined,
      open: (place) => opened.push(place),
      report: () => undefined,
    }).pipe(
      Effect.provideService(AgentNoticeDoors, {
        post: (notice) => posted.push(notice),
        badge: () => undefined,
        chime: () => undefined,
      }),
    );

    return (held: LaterHeld) => Effect.andThen(Queue.offer(later, held), settle);
  });
}

it.effect(
  "a Later item is told once as it comes due, never once completed, removed, or moved, nor again after a relaunch",
  () =>
    Effect.gen(function* () {
      const posted: AgentNotice[] = [];
      const opened: LinkDestination[] = [];
      const dueAt = Duration.toMillis(DUE_IN);
      const due = laterRow("due", dueAt);

      yield* Effect.scoped(
        Effect.gen(function* () {
          const tell = yield* launched(posted, opened);
          const completed = laterRow("completed", dueAt);
          const moved = laterRow("moved", dueAt);

          yield* tell({
            rows: [due, completed, laterRow("removed", dueAt), moved],
            fresh: true,
          });
          yield* tell({
            rows: [
              due,
              { ...completed, completedAt: 1 },
              { ...moved, remindAt: dueAt + Duration.toMillis(Duration.hours(1)) },
            ],
            fresh: true,
          });
          yield* TestClock.adjust(DUE_IN);
          yield* settle;
          assert.deepEqual(
            posted.map(({ subject }) => subject),
            [{ kind: NOTICE_KIND.LATER_DUE, laterId: "due" }],
          );
          yield* tell({ rows: [due], fresh: true });
          yield* TestClock.adjust(DUE_IN);
          yield* settle;
        }),
      );

      yield* Effect.scoped(
        Effect.gen(function* () {
          const tell = yield* launched(posted, opened);
          const earlier = laterRow("earlier", dueAt * 3);
          yield* tell({ rows: [due, earlier], fresh: false });
          yield* tell({ rows: [due, { ...earlier, remindAt: dueAt }], fresh: true });
        }),
      );

      assert.deepEqual(
        posted.map(({ title, body }) => ({ title, body })),
        [{ title: "Reminder", body: "Check due again" }],
      );
      posted[0]?.onClick();
      assert.deepEqual(opened, [
        { kind: LINK_DESTINATION.INBOX_ITEM, taskId: "task-1", itemId: "item-due" },
      ]);
    }),
);
