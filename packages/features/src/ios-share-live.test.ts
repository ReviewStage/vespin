import { it } from "@effect/vitest";
import { fakeCloudApi, HTTP_STATUS, type JsonValue } from "@repo/wire/testing";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect } from "vitest";
import {
  AGENT_BRIEF,
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
  MANAGER_ROLE,
} from "./agent-wire.js";
import { CLIENT_PLATFORM } from "./client-identity.js";
import { SHARE_CHAT_KIND, shareThreadMessages, shareThreadTitle } from "./ios-share-chats.js";
import {
  freshShareDestinations,
  readShareChat,
  readShareDestinations,
  readShareLinkStanding,
  readShareThread,
  type ShareDestinationsRead,
  type ShareReader,
} from "./ios-share-live.js";
import { SHARE_DESTINATION_KIND, type ShareDestinations } from "./ios-share-wire.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";
import { TASK_PRIORITY, TASK_STATUS } from "./task-wire.js";

const ACCOUNT = "user-dana";
const WORKSPACE = "workspace-1";
const TOKEN = "token-share-1";
const TASK_ID = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const AGENT_ID = "3c9e1d2a-6b7f-4e8a-9c0d-1e2f3a4b5c6d";
const CHIEF_ID = "3c9e1d2a-6b7f-4e8a-9c0d-1e2f3a4b5c01";
const NEW_MANAGER_ID = "3c9e1d2a-6b7f-4e8a-9c0d-1e2f3a4b5c02";
const HELD_MANAGER_ID = "3c9e1d2a-6b7f-4e8a-9c0d-1e2f3a4b5c03";
const GONE_MANAGER_ID = "3c9e1d2a-6b7f-4e8a-9c0d-1e2f3a4b5c04";

const LIST_PATH = "GET /api/agents";
const PERSON_PATH = "GET /api/live/person-page";
const CHAT_PATH = "GET /api/live/manager-chat";
const THREAD_PATH = "GET /api/live/manager-chat-thread";

function reader(token: ShareReader["token"] = Effect.succeed(TOKEN)): ShareReader {
  return {
    accountId: ACCOUNT,
    token,
    service: {
      origin: "https://vespin.test",
      client: { platform: CLIENT_PLATFORM.IOS, version: "0.1.0" },
    },
  };
}

function manager(id: string, title: string, createdAt: number): AgentSummary {
  return {
    id,
    taskId: null,
    model: "anthropic/claude-opus-5.6",
    effort: "medium",
    title,
    kind: AGENT_KIND.MANAGER,
    createdAt,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
  };
}

const CHIEF: AgentSummary = {
  ...manager(CHIEF_ID, "Chief of Staff", 1_000),
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  startedBy: { userId: ACCOUNT, name: "Dana" },
};

const HELD: ShareDestinations = {
  workspaceId: WORKSPACE,
  chief: { kind: SHARE_DESTINATION_KIND.MANAGER, id: CHIEF_ID, name: "Chief", at: 9_000 },
  rows: [
    { kind: SHARE_DESTINATION_KIND.MANAGER, id: HELD_MANAGER_ID, name: "Old name", at: 8_000 },
    { kind: SHARE_DESTINATION_KIND.MANAGER, id: GONE_MANAGER_ID, name: "Archived", at: 7_000 },
    {
      kind: SHARE_DESTINATION_KIND.AGENT,
      id: "agent-of-a-teammate",
      name: "Teammate's agent",
      task: "Theirs",
      at: 6_000,
    },
  ],
};

const READ: ShareDestinationsRead = {
  managers: [
    manager(NEW_MANAGER_ID, "Made on the web", 9_500),
    manager(HELD_MANAGER_ID, "New name", 2_000),
    CHIEF,
  ],
  agents: [],
  tasks: [],
};

function sealed(rows: readonly JsonValue[]): JsonValue {
  return { capability: "poll", queryFingerprint: "poll", expiresAt: 0, rows: JSON.stringify(rows) };
}

const TASK_ROW: JsonValue = {
  id: TASK_ID,
  workspaceId: WORKSPACE,
  name: "Refresh on resume",
  repository: null,
  ownerId: ACCOUNT,
  ownerName: "Dana",
  assigneeId: null,
  assigneeName: null,
  pinnedAt: null,
  pinPosition: null,
  createdAt: 1_000,
  updatedAt: 2_000,
  status: TASK_STATUS.TODO,
  priority: TASK_PRIORITY.NONE,
  number: 1,
};

const AGENT_ROW: JsonValue = {
  id: AGENT_ID,
  taskId: TASK_ID,
  workspaceId: WORKSPACE,
  model: "anthropic/claude-opus-5.6",
  effort: "medium",
  contextWindow: null,
  title: "Refresh fix",
  brief: AGENT_BRIEF.DESCRIPTION,
  repository: null,
  starterId: ACCOUNT,
  starterName: "Dana",
  automationId: null,
  automationName: null,
  archivedAt: null,
  archivedBy: null,
  archiverName: null,
  disabledServers: null,
  published: null,
  startedFrom: null,
  pinnedAt: null,
  pinPosition: null,
  createdAt: 3_000,
  turnId: null,
  turnStatus: null,
  cancelRequested: null,
  queuedAt: null,
  startedAt: null,
  settledAt: null,
  turnSessionEnded: null,
  awaitingLineAt: null,
};

describe("readShareDestinations", () => {
  it.effect("adds a Manager and an agent made since the app last ran, asked as the reader", () =>
    Effect.gen(function* () {
      const api = fakeCloudApi({
        [LIST_PATH]: {
          answer: () => ({ agents: [manager(NEW_MANAGER_ID, "Made on the web", 9_500)] }),
        },
        [PERSON_PATH]: {
          answer: () => ({
            url: "poll",
            queries: {
              counts: sealed([]),
              tasks: sealed([TASK_ROW]),
              agents: sealed([AGENT_ROW]),
            },
          }),
        },
      });

      const read = yield* Effect.provide(readShareDestinations(WORKSPACE, reader()), api.layer);

      if (read === undefined) throw new Error("The destinations were not read.");
      const fresh = freshShareDestinations(HELD, read, ACCOUNT, undefined);

      expect(fresh.rows).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: NEW_MANAGER_ID, name: "Made on the web" }),
          expect.objectContaining({
            id: AGENT_ID,
            name: "Refresh fix",
            task: "Refresh on resume",
          }),
        ]),
      );
      expect(new Set(api.credentials())).toEqual(new Set([TOKEN]));
    }),
  );

  it.effect("reads nothing where the service refuses either list, so the snapshot stands", () =>
    Effect.gen(function* () {
      const api = fakeCloudApi({
        [LIST_PATH]: { answer: () => ({ agents: [] }) },
        [PERSON_PATH]: { answer: () => ({}), status: HTTP_STATUS.SERVER_ERROR },
      });

      const read = yield* Effect.provide(readShareDestinations(WORKSPACE, reader()), api.layer);

      expect(read).toBeUndefined();
    }),
  );

  it.effect("gives up within ten seconds where the sign-in never renews", () =>
    Effect.gen(function* () {
      const api = fakeCloudApi({});

      const reading = yield* Effect.forkChild(
        Effect.provide(readShareDestinations(WORKSPACE, reader(Effect.never)), api.layer),
      );

      yield* TestClock.adjust("10 seconds");

      expect(yield* Fiber.join(reading)).toBeUndefined();
      expect(api.requests()).toEqual([]);
    }),
  );
});

describe("freshShareDestinations", () => {
  it("renames and adds Managers, drops an archived one, and keeps what the read does not cover", () => {
    const fresh = freshShareDestinations(HELD, READ, ACCOUNT, undefined);

    expect(fresh.chief).toMatchObject({ id: CHIEF_ID, name: "Chief of Staff", at: 9_000 });
    expect(fresh.rows.map((row) => [row.id, "name" in row ? row.name : row.title, row.at])).toEqual(
      [
        [NEW_MANAGER_ID, "Made on the web", 9_500],
        [HELD_MANAGER_ID, "New name", 8_000],
        ["agent-of-a-teammate", "Teammate's agent", 6_000],
      ],
    );
  });

  it("keeps the place the reader picked even where the read no longer lists it", () => {
    const fresh = freshShareDestinations(HELD, READ, ACCOUNT, GONE_MANAGER_ID);

    expect(fresh.rows.map(({ id }) => id)).toContain(GONE_MANAGER_ID);
  });

  it("drops an archived Chief of Staff, unless the reader picked it", () => {
    const read = { ...READ, managers: READ.managers.filter(({ id }) => id !== CHIEF_ID) };
    const idsOf = ({ chief, rows }: ShareDestinations) => [chief?.id, ...rows.map(({ id }) => id)];

    expect(idsOf(freshShareDestinations(HELD, read, ACCOUNT, undefined))).not.toContain(CHIEF_ID);
    expect(idsOf(freshShareDestinations(HELD, read, ACCOUNT, CHIEF_ID))).toContain(CHIEF_ID);
  });
});

function chatRow(seq: number, over: { readonly [key: string]: JsonValue } = {}): JsonValue {
  return {
    id: `message-${seq}`,
    seq,
    clientKey: `key-${seq}`,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Chief of Staff",
    text: `Line ${seq}`,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq,
    editedAt: null,
    reactionKinds: ["thumbsup"],
    reactionCounts: [1],
    reactionsReacted: [true],
    ...over,
  };
}

describe("readShareChat", () => {
  const place = { id: CHIEF_ID, kind: SHARE_DESTINATION_KIND.MANAGER } as const;

  it.effect(
    "reads a Manager's newest messages, with reactions and reply counts, newest first",
    () =>
      Effect.gen(function* () {
        const api = fakeCloudApi({
          [CHAT_PATH]: {
            answer: () => ({
              url: "poll",
              queries: { messages: sealed([chatRow(1), chatRow(2, { replyCount: 3 })]) },
            }),
          },
        });

        const chat = yield* Effect.provide(readShareChat(place, reader()), api.layer);

        expect(chat).toMatchObject({
          kind: SHARE_CHAT_KIND.MANAGER,
          messages: [
            {
              text: "Line 2",
              reactions: [{ kind: "thumbsup", count: 1, reacted: true }],
              thread: { count: 3 },
            },
            { text: "Line 1" },
          ],
        });
      }),
  );

  it.effect("reads an agent's newest messages, and an empty chat as empty rather than unread", () =>
    Effect.gen(function* () {
      const api = fakeCloudApi({
        [`GET /api/agents/${AGENT_ID}/messages/newest`]: {
          answer: () => ({
            messages: [],
            cursor: "0:0",
            status: AGENT_STATUS.COMPLETED,
            title: null,
          }),
        },
      });

      const chat = yield* Effect.provide(
        readShareChat({ id: AGENT_ID, kind: SHARE_DESTINATION_KIND.AGENT }, reader()),
        api.layer,
      );

      expect(chat).toEqual({ kind: SHARE_CHAT_KIND.AGENT, messages: [] });
    }),
  );

  it.effect("reads nothing with no token or where the service refuses", () =>
    Effect.gen(function* () {
      const api = fakeCloudApi({
        [CHAT_PATH]: { answer: () => ({}), status: HTTP_STATUS.SERVER_ERROR },
      });

      const signedOut = reader(Effect.succeed(undefined));

      expect(yield* Effect.provide(readShareChat(place, signedOut), api.layer)).toBeUndefined();
      expect(api.requests()).toEqual([]);
      expect(yield* Effect.provide(readShareChat(place, reader()), api.layer)).toBeUndefined();
    }),
  );
});

describe("readShareThread", () => {
  const thread = { to: CHIEF_ID, root: "message-1" };

  it.effect(
    "reads a thread's replies and its opening message, whether or not the chat holds it",
    () =>
      Effect.gen(function* () {
        const api = fakeCloudApi({
          [THREAD_PATH]: {
            answer: () => ({
              url: "poll",
              queries: {
                messages: sealed([
                  chatRow(3, { threadRoot: "message-1" }),
                  chatRow(4, { threadRoot: "message-1" }),
                ]),
                root: sealed([chatRow(1, { replyCount: 2 })]),
                askItems: sealed([]),
                askMessages: sealed([]),
                askFiles: sealed([]),
              },
            }),
          },
        });

        const read = yield* Effect.provide(readShareThread(thread, reader()), api.layer);

        if (read === undefined) throw new Error("The thread was not read.");

        expect(shareThreadMessages(undefined, read).map(({ text }) => text)).toEqual([
          "Line 4",
          "Line 3",
          "Line 1",
        ]);
      }),
  );

  it.effect("draws no thread the service no longer holds, though the chat still does", () =>
    Effect.gen(function* () {
      const api = fakeCloudApi({
        [CHAT_PATH]: {
          answer: () => ({
            url: "poll",
            queries: {
              messages: sealed([chatRow(1, { replyCount: 2, slackMirrored: true })]),
            },
          }),
        },
        [THREAD_PATH]: {
          answer: () => ({
            url: "poll",
            queries: {
              messages: sealed([]),
              root: sealed([]),
              askItems: sealed([]),
              askMessages: sealed([]),
              askFiles: sealed([]),
            },
          }),
        },
      });

      const chat = yield* Effect.provide(
        readShareChat({ id: CHIEF_ID, kind: SHARE_DESTINATION_KIND.MANAGER }, reader()),
        api.layer,
      );

      const read = yield* Effect.provide(readShareThread(thread, reader()), api.layer);

      if (chat === undefined || read === undefined) throw new Error("A read answered nothing.");

      expect(shareThreadTitle(chat, thread.root, undefined)).toBe("Slack thread");
      expect(shareThreadTitle(chat, "message-2", undefined)).toBe("Thread");
      expect(shareThreadMessages(chat, read)).toEqual([]);
    }),
  );

  it.effect("reads nothing where the service refuses, so the sheet can say so", () =>
    Effect.gen(function* () {
      const api = fakeCloudApi({
        [THREAD_PATH]: { answer: () => ({}), status: HTTP_STATUS.SERVER_ERROR },
      });

      expect(yield* Effect.provide(readShareThread(thread, reader()), api.layer)).toBeUndefined();
    }),
  );
});

describe("readShareLinkStanding", () => {
  it.effect("reads the state of a pull request a shared link or a chat names", () =>
    Effect.gen(function* () {
      const address = "https://github.com/ada/relay/pull/128";

      const api = fakeCloudApi({
        "GET /api/github/repositories/pull-request": {
          answer: () => ({
            pullRequest: { number: 128, title: "Invite a teammate", url: address, state: "merged" },
          }),
        },
      });

      const read = readShareLinkStanding(WORKSPACE, address, reader());

      expect(yield* Effect.provide(read, api.layer)).toMatchObject({
        title: "Invite a teammate",
        pullRequest: { number: 128, state: "merged" },
      });
    }),
  );
});
