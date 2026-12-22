import assert from "node:assert/strict";
import { beforeAll, it } from "@effect/vitest";
import type { LaterLiveRow } from "@repo/features/later-live";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { APP_SETTING_DEFAULTS, SOUND_WHEN, type SoundWhen } from "@repo/settings";
import type { CompletionSound } from "@repo/wire/app-settings";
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

beforeAll(() => import("@repo/features/markdown-plain-text"));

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
      preview: `Check **${id}** again:\n- the notes\n- the build`,
      sentAt: 0,
    },
    savedAt: 0,
    remindAt,
    completedAt: null,
  };
}

const settle = Effect.repeat(Effect.yieldNow, { times: 20 });

interface Launch {
  readonly remindsLater?: boolean;
  readonly soundWhen?: SoundWhen;
  readonly focused?: boolean;
  readonly chimed?: CompletionSound[];
}

function launched(posted: AgentNotice[], opened: LinkDestination[], launch: Launch = {}) {
  const { remindsLater = true, soundWhen = SOUND_WHEN.OFF, focused = false, chimed = [] } = launch;

  return Effect.gen(function* () {
    const later = yield* Queue.unbounded<LaterHeld | undefined>();
    yield* createAgentNotices({
      onUnseenChanged: () => undefined,
      onPanelFocusChanged: (listener) => {
        listener(focused);

        return () => undefined;
      },
      signedInAs: () => "reader@example.com",
      accountId: () => "reader",
      onAccountChanged: () => () => undefined,
      followAccountInbox: () => Stream.never,
      accounts: Stream.never,
      onInboxChanged: () => undefined,
      inboxFeed: Stream.never,
      later: Stream.fromQueue(later),
      remindsLater,
      sound: () => ({
        when: soundWhen,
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
        chime: (sound) => chimed.push(sound),
      }),
    );

    return (held: LaterHeld) => Effect.andThen(Queue.offer(later, held), settle);
  });
}

it.effect(
  "a Later item is told once on the desktop as it comes due and opens at its message, never once completed, removed, or moved, nor again after a relaunch, nor on a client that leaves reminders to the push",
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

      yield* Effect.scoped(
        Effect.gen(function* () {
          const tell = yield* launched(posted, opened, { remindsLater: false });
          const later = laterRow("off-desktop", dueAt * 4);
          yield* tell({ rows: [later], fresh: true });
          yield* TestClock.adjust(Duration.times(DUE_IN, 3));
          yield* settle;
        }),
      );

      assert.deepEqual(
        posted.map(({ title, body }) => ({ title, body })),
        [{ title: "Reminder", body: "Check due again:\n• the notes\n• the build" }],
      );
      posted[0]?.onClick();
      assert.deepEqual(opened, [
        {
          kind: LINK_DESTINATION.INBOX_ITEM,
          taskId: "task-1",
          itemId: "item-due",
          messageId: "message-due",
        },
      ]);
    }),
);

it.effect.each([
  { soundWhen: SOUND_WHEN.BACKGROUND, focused: false, chimes: 1, posts: 1 },
  { soundWhen: SOUND_WHEN.BACKGROUND, focused: true, chimes: 0, posts: 0 },
  { soundWhen: SOUND_WHEN.ALWAYS, focused: true, chimes: 1, posts: 0 },
  { soundWhen: SOUND_WHEN.OFF, focused: false, chimes: 0, posts: 1 },
])(
  "a due Later item sounds as an ask does with the sound $soundWhen and the panel focused: $focused",
  ({ soundWhen, focused, chimes, posts }) =>
    Effect.scoped(
      Effect.gen(function* () {
        const posted: AgentNotice[] = [];
        const chimed: CompletionSound[] = [];
        const tell = yield* launched(posted, [], { soundWhen, focused, chimed });

        yield* tell({ rows: [laterRow("due", Duration.toMillis(DUE_IN))], fresh: true });
        yield* TestClock.adjust(DUE_IN);
        yield* settle;

        assert.deepEqual(chimed, Array(chimes).fill(APP_SETTING_DEFAULTS.askSound));
        assert.equal(posted.length, posts);
      }),
    ),
);
