import { it } from "@effect/vitest";
import { fakeCloudApi, HTTP_STATUS } from "@repo/wire/testing";
import { Effect } from "effect";
import { expect } from "vitest";
import { AGENT_STATUS } from "./agent-wire.js";
import { CLIENT_PLATFORM } from "./client-identity.js";
import { sendShare, sharedField, shareKeptNote } from "./ios-share-extension.js";
import { type ShareSend, shareSendKeys, shareSendOf } from "./ios-share-send.js";
import {
  managerSuggestionDonationOf,
  managerSuggestionSeedsOf,
  SHARE_DESTINATION_KIND,
  SHARE_SUGGESTION_SEED,
  type ShareDestination,
  type ShareDestinations,
  shareDraftJson,
  shareDraftOf,
  shareSuggestionConversationId,
  shareSuggestionTargetOf,
  suggestedSharePick,
} from "./ios-share-wire.js";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "./manager-face.js";

const TASK_ID = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const AGENT_ID = "3c9e1d2a-6b7f-4e8a-9c0d-1e2f3a4b5c6d";
const TOKEN = "token-share-1";

const SERVICE = {
  origin: "https://vespin.test",
  client: { platform: CLIENT_PLATFORM.IOS, version: "0.1.0" },
};

const CHIEF = "m-chief";

const ROWS: readonly ShareDestination[] = [
  { kind: SHARE_DESTINATION_KIND.MANAGER, id: CHIEF, name: "Chief of Staff", at: 2 },
  { kind: SHARE_DESTINATION_KIND.AGENT, id: "a-fix", name: "Refresh fix", task: "Refresh", at: 1 },
];

const AGENT = {
  id: AGENT_ID,
  taskId: TASK_ID,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: null,
  createdAt: 1_800_000_300_000,
  status: AGENT_STATUS.STARTING,
  turnId: null,
};

function sendTo(to: string, thread?: string): ShareSend {
  const send = shareSendOf({
    to,
    thread,
    rows: ROWS,
    text: "Read this",
    attachments: [],
    keyOf: (place) => `key-${place}`,
  });

  if (send === undefined) throw new Error(`No share row ${to}.`);

  return send;
}

it("a picture shared with words fills the field with both, and one shared alone adds no words", () => {
  const picture = { links: [], title: undefined, pictures: ["file:///shared-pictures/one.jpg"] };
  const alone = sharedField({ ...picture, texts: [] });
  const both = sharedField({ ...picture, texts: ["Is this the bug?", "Is this the bug?"] });

  expect(alone.words).not.toContain("one.jpg");
  expect(both).toEqual({
    words: `Is this the bug?\n\n${alone.words}`,
    pictures: alone.pictures,
  });
  expect(both.pictures).toHaveLength(1);
});

it.effect("a share the service took went, and one it refused did not", () =>
  Effect.gen(function* () {
    const api = fakeCloudApi({
      "POST /api/agents/m-chief/chat-messages": {
        answer: () => ({ agent: AGENT, messageId: "message-1" }),
        status: 201,
      },
      "POST /api/agents/a-fix/messages": {
        answer: () => ({}),
        status: HTTP_STATUS.SERVER_ERROR,
      },
    });

    const toChief = yield* Effect.provide(sendShare(sendTo(CHIEF), TOKEN, SERVICE), api.layer);
    const toAgent = yield* Effect.provide(sendShare(sendTo("a-fix"), TOKEN, SERVICE), api.layer);

    expect({ toChief: toChief.went, toAgent: toAgent.went }).toEqual({
      toChief: true,
      toAgent: false,
    });
  }),
);

it.effect("a share sent in a Manager's thread posts into that thread", () =>
  Effect.gen(function* () {
    const api = fakeCloudApi({
      "POST /api/agents/m-chief/chat-messages": {
        answer: () => ({ agent: AGENT, messageId: "message-1" }),
        status: 201,
      },
    });

    yield* Effect.provide(sendShare(sendTo(CHIEF, "root-1"), TOKEN, SERVICE), api.layer);

    expect(api.requests().map(({ body }) => JSON.parse(String(body)))).toMatchObject([
      { text: "Read this", threadRoot: "root-1" },
    ]);
  }),
);

it("a share kept from a thread is sent again there under its own key, and elsewhere under a new one", () => {
  const draft = shareDraftOf(
    shareDraftJson({
      accountId: "user-dana",
      prompt: "Read this",
      destinations: [CHIEF],
      thread: "root-1",
      keys: { [CHIEF]: "key-kept" },
      keptAt: 1,
    }),
    "user-dana",
  );

  if (draft === undefined) throw new Error("The draft was not read.");
  let made = 0;

  const keyOf = shareSendKeys(() => `key-${++made}`, {
    words: draft.prompt,
    thread: draft.thread,
    keys: new Map(Object.entries(draft.keys ?? {})),
  });

  const inThread = { to: CHIEF, thread: "root-1" };
  const inChat = { to: CHIEF, thread: undefined };

  expect(keyOf("Read this ", inThread)).toBe("key-kept");
  expect(keyOf("Read this", inChat)).toBe("key-1");
  expect(keyOf("Read this", inChat)).toBe("key-1");
  expect(keyOf("Read that", inThread)).toBe("key-2");
});

it.effect("with no token a share sends nothing, does not go, and asks to renew the sign-in", () =>
  Effect.gen(function* () {
    const api = fakeCloudApi({});

    const sent = yield* Effect.provide(sendShare(sendTo("a-fix"), undefined, SERVICE), api.layer);

    expect(sent.went).toBe(false);
    expect(shareKeptNote(sent)).toBe(
      "Open Vespin to renew its sign-in, then send this from there.",
    );
    expect(api.requests()).toEqual([]);
  }),
);

it("a manager suggestion round-trips its workspace and manager id and pre-selects only a matching manager in the active workspace", () => {
  const donation = managerSuggestionDonationOf({
    workspaceId: "ws-1",
    agentId: CHIEF,
    name: "Chief of Staff",
    face: {
      character: MANAGER_FACE_CHARACTER.CAT,
      color: MANAGER_FACE_COLOR.BLUE,
      glyph: "hard-hat",
    },
  });

  expect(shareSuggestionTargetOf(donation.conversationId)).toEqual({
    workspaceId: "ws-1",
    agentId: CHIEF,
  });
  expect(donation).toMatchObject({
    agentId: CHIEF,
    name: "Chief of Staff",
    character: MANAGER_FACE_CHARACTER.CAT,
    color: MANAGER_FACE_COLOR.BLUE,
    glyph: "hard-hat",
  });

  const destinations: ShareDestinations = {
    workspaceId: "ws-1",
    chief: { kind: SHARE_DESTINATION_KIND.MANAGER, id: CHIEF, name: "Chief of Staff", at: 3 },
    rows: [
      { kind: SHARE_DESTINATION_KIND.MANAGER, id: "m-ios", name: "iOS engineer", at: 2 },
      {
        kind: SHARE_DESTINATION_KIND.AGENT,
        id: "a-fix",
        name: "Refresh fix",
        task: "Refresh",
        at: 1,
      },
    ],
  };

  expect(suggestedSharePick(donation.conversationId, destinations)).toBe(CHIEF);
  expect(
    suggestedSharePick(
      shareSuggestionConversationId({ workspaceId: "ws-1", agentId: "m-ios" }),
      destinations,
    ),
  ).toBe("m-ios");
  expect(
    suggestedSharePick(
      shareSuggestionConversationId({ workspaceId: "ws-2", agentId: CHIEF }),
      destinations,
    ),
  ).toBeUndefined();
  expect(
    suggestedSharePick(
      shareSuggestionConversationId({ workspaceId: "ws-1", agentId: "a-fix" }),
      destinations,
    ),
  ).toBeUndefined();
  expect(suggestedSharePick("not-json", destinations)).toBeUndefined();
});

it("manager suggestion seeding picks the chief and recent managers up to the cap and respects the cooldown", () => {
  const now = 1_800_000_000_000;

  const destinations: ShareDestinations = {
    workspaceId: "ws-1",
    chief: { kind: SHARE_DESTINATION_KIND.MANAGER, id: CHIEF, name: "Chief of Staff", at: now - 1 },
    rows: [
      { kind: SHARE_DESTINATION_KIND.MANAGER, id: CHIEF, name: "Chief of Staff", at: now - 1 },
      { kind: SHARE_DESTINATION_KIND.AGENT, id: "a-1", name: "Worker", task: "Fix", at: now },
      ...Array.from({ length: SHARE_SUGGESTION_SEED.MAX_MANAGERS + 2 }, (_, index) => ({
        kind: SHARE_DESTINATION_KIND.MANAGER,
        id: `m-${index}`,
        name: `Manager ${index}`,
        at: now - (index + 2) * 1000,
      })),
    ],
  };

  const first = managerSuggestionSeedsOf(destinations, new Map(), now);
  expect(first.map((seed) => seed.agentId)).toEqual([CHIEF, "m-0", "m-1", "m-2", "m-3", "m-4"]);
  expect(first[0]?.at).toBe(now - 1);

  const donatedAt = new Map<string, number>([
    [first[0]?.conversationId ?? "", now - SHARE_SUGGESTION_SEED.COOLDOWN_MS + 1],
    [first[1]?.conversationId ?? "", now - SHARE_SUGGESTION_SEED.COOLDOWN_MS],
  ]);

  const throttled = managerSuggestionSeedsOf(destinations, donatedAt, now);
  expect(throttled.map((seed) => seed.agentId)).toEqual(["m-0", "m-1", "m-2", "m-3", "m-4"]);

  const zeroTimestamp = managerSuggestionDonationOf({
    workspaceId: "ws-1",
    agentId: CHIEF,
    name: "Chief of Staff",
    at: 0,
  });

  expect(zeroTimestamp.at).toBeUndefined();
});
