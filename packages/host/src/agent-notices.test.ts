import assert from "node:assert/strict";
import { beforeAll, it } from "@effect/vitest";
import type { LaterLiveRow } from "@repo/features/later-live";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { ManagerThreadMessage, ManagerThreadView } from "@repo/features/manager-threads-live";
import { APP_SETTING_DEFAULTS, SOUND_WHEN, type SoundWhen } from "@repo/settings";
import { Duration, Effect, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import {
  type AgentNotice,
  AgentNoticeDoors,
  createAgentNotices,
  type LaterHeld,
  NOTICE_KIND,
  type ThreadsHeld,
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

function launched(posted: AgentNotice[], opened: LinkDestination[], remindsLater = true) {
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
      threads: Stream.never,
      later: Stream.fromQueue(later),
      remindsLater,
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
          const tell = yield* launched(posted, opened, false);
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

const READER = "reader";

const TEAMMATE = "teammate";

const MENTION = `[@Reader](https://vespin.dev/stage/person/${READER})`;

function said(id: string, authorUserId: string, text: string, at: number): ManagerThreadMessage {
  return {
    agentId: "manager-1",
    id,
    seq: at,
    clientKey: id,
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId,
    authorName: authorUserId === TEAMMATE ? "Ada Lovelace" : "Reader",
    text,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: at,
    editedAt: null,
    reactions: [],
  };
}

function threadOf(root: ManagerThreadMessage): ManagerThreadView {
  return {
    agentId: root.agentId,
    rootId: root.id,
    rootSeq: root.seq,
    latestSeq: root.seq,
    replyCount: 0,
    managerTitle: "Product",
    managerFace: null,
    lastActivityAt: root.createdAt,
    unread: false,
    readThrough: null,
    markedUnread: false,
    remindAt: null,
    remindThrough: null,
    root,
    replies: [],
    askedEarlier: [],
  };
}

const mentionsTold = (when: SoundWhen, notifies: boolean) =>
  Effect.gen(function* () {
    const posted: AgentNotice[] = [];
    const opened: LinkDestination[] = [];
    const chimed: string[] = [];
    const threads = yield* Queue.unbounded<ThreadsHeld | undefined>();
    yield* createAgentNotices({
      onUnseenChanged: () => undefined,
      onPanelFocusChanged: () => () => undefined,
      signedInAs: () => "reader@example.com",
      accountId: () => READER,
      onAccountChanged: () => () => undefined,
      followAccountInbox: () => Stream.never,
      accounts: Stream.never,
      onInboxChanged: () => undefined,
      inboxFeed: Stream.never,
      threads: Stream.fromQueue(threads),
      later: Stream.never,
      remindsLater: false,
      sound: () => ({
        when,
        sound: APP_SETTING_DEFAULTS.completionSound,
        askSound: APP_SETTING_DEFAULTS.askSound,
      }),
      notify: () => notifies,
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

    const standing = threadOf(said("standing", TEAMMATE, `Earlier ${MENTION}`, 10));
    const fresh = threadOf(said("fresh", TEAMMATE, `**Look** at this, ${MENTION}`, 20));

    const others = [
      threadOf(said("own", READER, `Note to ${MENTION}`, 21)),
      threadOf(said("plain", TEAMMATE, "No one named", 22)),
      threadOf(said("older-page", TEAMMATE, `Long ago ${MENTION}`, 1)),
    ];

    yield* Queue.offer(threads, { readerId: READER, threads: [standing] });
    yield* settle;
    yield* Queue.offer(threads, { readerId: READER, threads: [fresh, standing, ...others] });
    yield* settle;
    yield* Queue.offer(threads, undefined);
    yield* Queue.offer(threads, { readerId: READER, threads: [fresh, standing, ...others] });
    yield* settle;
    yield* TestClock.adjust(Duration.seconds(5));
    yield* settle;
    posted[0]?.onClick();

    return { posted: posted.map(({ title, body }) => ({ title, body })), opened, chimed };
  });

it.effect(
  "a teammate's new mention is told once, with the Needs you sound, and opens its message; the reader's own, one standing at launch, and one off an older page are not",
  () =>
    Effect.gen(function* () {
      const told = yield* mentionsTold(SOUND_WHEN.BACKGROUND, true);

      assert.deepEqual(told, {
        posted: [{ title: "Ada Lovelace", body: "Look at this, @Reader" }],
        opened: [{ kind: LINK_DESTINATION.MESSAGE, agentId: "manager-1", messageId: "fresh" }],
        chimed: [APP_SETTING_DEFAULTS.askSound],
      });
    }),
);

it.effect("a teammate's mention is silent where the reader turned sounds and notices off", () =>
  Effect.gen(function* () {
    const told = yield* mentionsTold(SOUND_WHEN.OFF, false);

    assert.deepEqual([told.posted, told.chimed], [[], []]);
  }),
);
