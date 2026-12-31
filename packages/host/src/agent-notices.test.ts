import assert from "node:assert/strict";
import { beforeAll, expect, it } from "@effect/vitest";
import type { AccountInboxEntry } from "@repo/features/account-inbox-wire";
import type { AgentAccountInboxAnswerView } from "@repo/features/agent-view";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
  type ManagerNotice,
} from "@repo/features/agent-wire";
import type { LaterLiveRow } from "@repo/features/later-live";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { APP_SETTING_DEFAULTS, SOUND_WHEN, type SoundWhen } from "@repo/settings";
import type { CompletionSound } from "@repo/wire/app-settings";
import { Cause, Duration, Effect, ErrorReporter, Queue, Stream } from "effect";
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
    workspaceId: "workspace-1",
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
      tasks: new Map(),
      open: (place) => opened.push(place),
      report: () => undefined,
    }).pipe(
      Effect.provideService(AgentNoticeDoors, {
        post: (notice) => posted.push(notice),
        badge: () => undefined,
        waitingCount: () => undefined,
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

const READER = "reader";
const UPDATE_SOUND = APP_SETTING_DEFAULTS.completionSound;
const NEEDS_YOU_SOUND = APP_SETTING_DEFAULTS.askSound;

function agentRow(id: string, fields: Partial<AgentSummary> = {}): AgentSummary {
  return {
    id,
    taskId: null,
    model: "anthropic/claude-opus-5.6",
    effort: "medium",
    title: id,
    createdAt: 0,
    status: AGENT_STATUS.RUNNING,
    turnId: "turn-1",
    startedBy: { userId: READER, name: "Ada" },
    ...fields,
  };
}

function managerNotice(fields: Partial<ManagerNotice> = {}): ManagerNotice {
  return {
    messageId: "message-1",
    to: READER,
    text: "The release is out.",
    at: 1,
    needsYou: false,
    ...fields,
  };
}

const moved = Effect.fnUntraced(function* (before: AgentSummary[], after: AgentSummary[]) {
  const posted: AgentNotice[] = [];
  const opened: LinkDestination[] = [];
  const chimed: CompletionSound[] = [];
  const unseen: string[][] = [];

  const notices = yield* createAgentNotices({
    onUnseenChanged: (agents) => unseen.push([...agents]),
    onPanelFocusChanged: () => () => undefined,
    signedInAs: () => "reader@example.com",
    accountId: () => READER,
    onAccountChanged: () => () => undefined,
    followAccountInbox: () => Stream.never,
    accounts: Stream.never,
    onInboxChanged: () => undefined,
    inboxFeed: Stream.never,
    later: Stream.never,
    remindsLater: false,
    sound: () => ({ when: SOUND_WHEN.ALWAYS, sound: UPDATE_SOUND, askSound: NEEDS_YOU_SOUND }),
    notify: () => true,
    tasks: new Map([
      ["loose-task", { name: "Loose" }],
      [
        "managed-task",
        {
          name: "Managed",
          manager: {
            agentId: "shared-manager",
            name: "Release",
            face: { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE },
          },
        },
      ],
    ]),
    open: (place) => opened.push(place),
    report: () => undefined,
  }).pipe(
    Effect.provideService(AgentNoticeDoors, {
      post: (notice) => posted.push(notice),
      badge: () => undefined,
      waitingCount: () => undefined,
      chime: (sound) => chimed.push(sound),
    }),
  );

  notices.observeFollowed(before, ["loose-task", "managed-task"]);
  yield* settle;
  notices.observeFollowed(after, ["loose-task", "managed-task"]);
  notices.observeFollowed(
    after.map((agent) => ({ ...agent })),
    ["loose-task", "managed-task"],
  );
  yield* settle;
  yield* TestClock.adjust(Duration.seconds(2));
  yield* settle;

  for (const notice of posted) notice.onClick();

  return { posted: posted.map(({ title, body }) => ({ title, body })), opened, chimed, unseen };
});

const SILENT = { posted: [], opened: [], chimed: [], unseen: [] };

it.effect.each([
  { name: "an answer or result", needsYou: false, sound: UPDATE_SOUND },
  { name: "an alert", needsYou: true, sound: NEEDS_YOU_SOUND },
])("$name from a Manager is told once in its words, as its turn ends too", ({ needsYou, sound }) =>
  Effect.gen(function* () {
    const manager = agentRow("Release", { kind: AGENT_KIND.MANAGER });

    const told = yield* moved(
      [manager],
      [{ ...manager, status: AGENT_STATUS.COMPLETED, notice: managerNotice({ needsYou }) }],
    );

    expect(told).toEqual({
      posted: [{ title: "Release", body: "The release is out." }],
      opened: [{ kind: LINK_DESTINATION.MESSAGE, agentId: "Release", messageId: "message-1" }],
      chimed: [sound],
      unseen: [],
    });
  }),
);

it.effect(
  "a Manager's turn ending with nothing said, or with a message for someone else, is silent",
  () =>
    Effect.gen(function* () {
      const manager = agentRow("Release", { kind: AGENT_KIND.MANAGER, notice: managerNotice() });
      const done = { ...manager, status: AGENT_STATUS.COMPLETED };

      const toTeammate = managerNotice({ messageId: "message-2", at: 2, to: "teammate" });

      expect(yield* moved([manager], [done])).toEqual(SILENT);
      expect(yield* moved([manager], [{ ...done, notice: toTeammate }])).toEqual(SILENT);
    }),
);

it.effect("an agent finishing is told only where no Manager is over it", () =>
  Effect.gen(function* () {
    const manager = agentRow("own-manager", { kind: AGENT_KIND.MANAGER });
    const started = agentRow("started", { taskId: "loose-task", startedByAgentId: "own-manager" });
    const onTask = agentRow("on-task", { taskId: "managed-task" });
    const standalone = agentRow("standalone", { taskId: "loose-task" });
    const agents = [manager, started, onTask, standalone];

    const told = yield* moved(
      agents,
      agents.map((agent) => ({ ...agent, status: AGENT_STATUS.COMPLETED })),
    );

    expect(told.posted).toEqual([{ title: "standalone", body: "Your agent finished." }]);
    expect(told.chimed).toEqual([UPDATE_SOUND]);
  }),
);

it.effect.each([
  { name: "a Manager", agent: agentRow("Release", { kind: AGENT_KIND.MANAGER }) },
  { name: "an agent under a Manager", agent: agentRow("Release", { taskId: "managed-task" }) },
])("$name failing is still told", ({ agent }) =>
  Effect.gen(function* () {
    const told = yield* moved([agent], [{ ...agent, status: AGENT_STATUS.FAILED }]);

    expect(told.posted).toEqual([{ title: "Release", body: "Your agent failed." }]);
    expect(told.chimed).toEqual([UPDATE_SOUND]);
  }),
);

it.effect("messages from two idle Managers at once are each counted once, as updates", () =>
  Effect.gen(function* () {
    const managers = ["Release", "Product"].map((id) =>
      agentRow(id, { kind: AGENT_KIND.MANAGER, status: AGENT_STATUS.COMPLETED }),
    );

    const told = yield* moved(
      managers,
      managers.map((manager) => ({ ...manager, notice: managerNotice({ messageId: manager.id }) })),
    );

    expect(told.posted).toEqual([{ title: "2 updates", body: "Release, Product" }]);
  }),
);

it.effect("alerts told with an update open the newest alert's message", () =>
  Effect.gen(function* () {
    const managers = ["Release", "Product", "Docs"].map((id) =>
      agentRow(id, { kind: AGENT_KIND.MANAGER }),
    );

    const told = yield* moved(
      managers,
      managers.map((manager) => ({
        ...manager,
        notice: managerNotice({ messageId: manager.id, needsYou: manager.id !== "Docs" }),
      })),
    );

    expect(told.posted).toEqual([
      { title: "1 update, 2 need you", body: "Release, Product, Docs" },
    ]);
    expect(told.opened).toEqual([
      { kind: LINK_DESTINATION.MESSAGE, agentId: "Product", messageId: "Product" },
    ]);
  }),
);

function waitingEntry(id: string, entry: Partial<AccountInboxEntry> = {}): AccountInboxEntry {
  return {
    id,
    taskId: "task-1",
    agentId: "agent-1",
    agentTitle: "Release",
    agentModel: "anthropic/claude-opus-5.6",
    waitsOn: "reader",
    title: "Ship it?",
    revision: 1,
    postedAt: 0,
    updatedAt: 0,
    asking: true,
    ...entry,
  };
}

it.effect(
  "tells the count of every due ask waiting on the reader, on a task or on none, from the service's answers alone, never a kept one or the sign-in before them, again as a reminder comes due, and none once the reader is signed out",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const counts: number[] = [];
        const accounts = yield* Queue.unbounded<string | undefined>();
        const answers = yield* Queue.unbounded<AgentAccountInboxAnswerView>();
        yield* createAgentNotices({
          onUnseenChanged: () => undefined,
          onPanelFocusChanged: () => () => undefined,
          signedInAs: () => "reader@example.com",
          accountId: () => "reader",
          onAccountChanged: () => () => undefined,
          followAccountInbox: () => Stream.fromQueue(answers),
          accounts: Stream.fromQueue(accounts),
          onInboxChanged: () => undefined,
          inboxFeed: Stream.never,
          later: Stream.never,
          remindsLater: false,
          sound: () => ({
            when: SOUND_WHEN.OFF,
            sound: APP_SETTING_DEFAULTS.completionSound,
            askSound: APP_SETTING_DEFAULTS.askSound,
          }),
          notify: () => false,
          tasks: new Map(),
          open: () => undefined,
          report: () => undefined,
        }).pipe(
          Effect.provideService(AgentNoticeDoors, {
            post: () => undefined,
            badge: () => undefined,
            waitingCount: (count) => counts.push(count),
            chime: () => undefined,
          }),
        );

        const items = [
          waitingEntry("on-a-task"),
          waitingEntry("in-another-workspace", { taskId: "task-2", agentId: "agent-2" }),
          waitingEntry("from-a-manager", { taskId: null, agentId: "manager-1" }),
          waitingEntry("came-due", { remindAt: 0 }),
          waitingEntry("later", { remindAt: Duration.toMillis(DUE_IN) }),
          waitingEntry("a-teammates", { waitsOn: "teammate" }),
        ];

        const answer = { items, tasks: [], cursor: "1", readAt: 0 };

        yield* Queue.offer(accounts, undefined);
        yield* Queue.offer(accounts, "reader@example.com");
        yield* settle;
        yield* Queue.offer(answers, { ...answer, kept: true });
        yield* settle;
        expect(counts).toEqual([]);

        yield* Queue.offer(answers, answer);
        yield* settle;
        expect(counts).toEqual([4]);

        yield* Queue.offer(answers, { ...answer, items: items.slice(1), cursor: "2" });
        yield* settle;
        expect(counts).toEqual([4, 3]);

        yield* TestClock.adjust(DUE_IN);
        yield* settle;
        expect(counts).toEqual([4, 3, 4]);

        yield* Queue.offer(accounts, undefined);
        yield* settle;
        expect(counts).toEqual([4, 3, 4, 0]);
      }),
    ),
);

it.effect("a defect noting an Inbox answer reaches error reporting as well as the log", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const defect = new Error("the account could not be read");
      const logged: string[] = [];
      const reported: unknown[] = [];
      yield* createAgentNotices({
        onUnseenChanged: () => undefined,
        onPanelFocusChanged: () => () => undefined,
        signedInAs: () => {
          throw defect;
        },
        accountId: () => READER,
        onAccountChanged: () => () => undefined,
        followAccountInbox: () => Stream.make({ items: [], tasks: [], cursor: "1", readAt: 0 }),
        accounts: Stream.make("reader@example.com"),
        onInboxChanged: () => undefined,
        inboxFeed: Stream.never,
        later: Stream.never,
        remindsLater: false,
        sound: () => ({ when: SOUND_WHEN.OFF, sound: UPDATE_SOUND, askSound: NEEDS_YOU_SOUND }),
        notify: () => false,
        tasks: new Map(),
        open: () => undefined,
        report: (line) => logged.push(line),
      }).pipe(
        Effect.provideService(AgentNoticeDoors, {
          post: () => undefined,
          badge: () => undefined,
          waitingCount: () => undefined,
          chime: () => undefined,
        }),
        Effect.provideService(
          ErrorReporter.CurrentErrorReporters,
          new Set([ErrorReporter.make(({ cause }) => reported.push(Cause.squash(cause)))]),
        ),
      );
      yield* settle;

      expect(reported).toEqual([defect]);
      expect(logged).toEqual([
        "the inbox answer could not be noted: the account could not be read",
      ]);
    }),
  ),
);
