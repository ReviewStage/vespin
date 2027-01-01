import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import {
  PRODUCT_EVENT,
  PRODUCT_SEND_KIND,
  PRODUCT_SEND_PHASE,
  type ProductEvent,
  productEventFromWire,
} from "@repo/features/analytics";
import { INBOX_MESSAGE_AUTHOR, type InboxMessage } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { AppManagerChat, AppTranscript } from "@repo/host/app-state";
import { MESSAGE_ROLE } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { act, createElement } from "react";
import { AppState } from "react-native";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  agentSendPlace,
  type SendTold,
  timedSend,
  timedSendCount,
  useAgentSendPhases,
  useReplyPhases,
} from "./send-phases.js";

const counted: Omit<ProductEvent, "at">[] = [];

const TOLD: SendTold = {
  count: (name, properties) => {
    counted.push({ name, properties });
  },
  build: { app_build: "214" },
};

const AT = 1_000_000;
const KEY = "5b0c4c0e-6a57-4c0c-9d53-0a4c3a1f7e01";
const WORDS = "Ship it to Ada";

const { OPTIMISTIC, ACK, RECONCILED } = PRODUCT_SEND_PHASE;

const appChanges = new Set<() => void>();
let frames: (() => void)[] = [];
let mounted: ReactTestRenderer[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance", "Date"], now: AT });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (frame: () => void) => frames.push(frame));

  vi.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
    appChanges.add(() => listener("background"));

    return { remove: () => undefined };
  });
});

afterEach(async () => {
  await act(async () => {
    for (const screen of mounted) screen.unmount();
  });
  expect(timedSendCount()).toBe(0);
  mounted = [];
  frames = [];
  counted.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function paint() {
  const due = frames;
  frames = [];

  for (const frame of due) frame();
}

async function screenOf<Shown>(useCount: (shown: Shown) => void, first: Shown) {
  function Screen({ shown }: { readonly shown: Shown }) {
    useCount(shown);

    return null;
  }

  let screen: ReactTestRenderer | undefined;
  await act(async () => {
    screen = create(createElement(Screen, { shown: first }));
  });

  if (screen !== undefined) mounted.push(screen);

  return {
    commit: (shown: Shown) => act(async () => screen?.update(createElement(Screen, { shown }))),
    leave: () => act(async () => screen?.unmount()),
  };
}

const inboxScreen = () =>
  screenOf<readonly InboxMessage[]>((thread) => useReplyPhases(TOLD, { id: "item", thread }), []);

const agentScreen = (place: string) =>
  screenOf<AppManagerChat | AppTranscript | undefined>(
    (page) => useAgentSendPhases(TOLD, place, page),
    undefined,
  );

function sends(pressed: Partial<Parameters<typeof timedSend>[1]> = {}) {
  let settle: (went: boolean) => void = () => undefined;

  const answer = new Promise<boolean>((resolve) => {
    settle = resolve;
  });

  const sent = timedSend(
    TOLD,
    {
      key: KEY,
      place: "item",
      sendKind: PRODUCT_SEND_KIND.THREAD_POST,
      pictures: false,
      sentAt: AT,
      ...pressed,
    },
    () => answer,
  );

  return (went: boolean) => {
    settle(went);

    return sent;
  };
}

const reply = (given: Partial<InboxMessage> = {}): InboxMessage => ({
  id: KEY,
  clientKey: KEY,
  author: INBOX_MESSAGE_AUTHOR.MEMBER,
  text: WORDS,
  createdAt: AT,
  ...given,
});

function phases() {
  return counted.map(({ properties }) => properties);
}

const phaseCounted = (send_phase: string, drawn_ms: number, send_kind: string) => ({
  send_phase,
  drawn_ms,
  send_kind,
  reply_kind: "words",
  app_build: "214",
});

it("counts an inbox reply as it paints, as the service takes it, and as the service's row replaces it", async () => {
  const screen = await inboxScreen();
  const settle = sends();

  await screen.commit([reply()]);
  paint();
  vi.advanceTimersByTime(320);
  await settle(true);
  await screen.commit([reply()]);
  paint();
  vi.advanceTimersByTime(500);
  await screen.commit([reply({ createdAt: AT + 90 })]);
  paint();
  await screen.commit([reply({ createdAt: AT + 90 })]);
  paint();

  const kind = PRODUCT_SEND_KIND.THREAD_POST;
  expect(phases()).toEqual([
    phaseCounted(OPTIMISTIC, 0, kind),
    phaseCounted(ACK, 300, kind),
    phaseCounted(RECONCILED, 800, kind),
  ]);

  for (const { name, properties } of counted) {
    expect(name).toBe(PRODUCT_EVENT.REPLY_DRAWN);
    expect(productEventFromWire({ name, at: AT, properties: { ...properties } })).toEqual({
      name,
      at: AT,
      properties,
    });
  }

  expect(JSON.stringify(counted)).not.toMatch(new RegExp(`${WORDS}|${KEY}|item`));
});

it("tells an inbox answer's own row from the service's by its id", async () => {
  const screen = await inboxScreen();
  const settle = sends({ sendKind: PRODUCT_SEND_KIND.INBOX_ANSWER });

  await screen.commit([reply({ createdAt: AT + 4 })]);
  paint();
  await screen.commit([reply({ id: "minted", createdAt: AT + 90 })]);
  paint();
  await settle(true);

  const kind = PRODUCT_SEND_KIND.INBOX_ANSWER;
  expect(phases()).toEqual([
    phaseCounted(OPTIMISTIC, 0, kind),
    phaseCounted(RECONCILED, 0, kind),
    phaseCounted(ACK, 0, kind),
  ]);
});

const going = { clientKey: KEY, text: WORDS, sentAt: AT };

const chatMessage: AppManagerChat["messages"][number] = {
  id: KEY,
  seq: 4,
  clientKey: KEY,
  authorKind: MANAGER_CHAT_AUTHOR.PERSON,
  authorUserId: "ada",
  authorName: "Ada",
  text: WORDS,
  attachments: [],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: AT,
  editedAt: null,
};

const landedLine: AgentTranscriptMessage = {
  id: "row",
  role: MESSAGE_ROLE.USER,
  parts: [],
  clientId: sentLineId(KEY),
};

it.each<{
  readonly where: string;
  readonly place: string;
  readonly out: AppManagerChat | AppTranscript;
  readonly landed: AppManagerChat | AppTranscript;
}>([
  {
    where: "a manager's chat",
    place: agentSendPlace("agent", undefined),
    out: { messages: [], sending: [going] },
    landed: { messages: [chatMessage] },
  },
  {
    where: "a thread in a manager's chat",
    place: agentSendPlace("agent", "root"),
    out: { messages: [], sending: [{ ...going, threadRoot: "root" }] },
    landed: { messages: [{ ...chatMessage, threadRoot: "root" }] },
  },
  {
    where: "a coding agent's transcript",
    place: agentSendPlace("agent", undefined),
    out: { messages: [], pages: 1, sending: [{ ...going, id: sentLineId(KEY), steers: false }] },
    landed: { messages: [landedLine], pages: 1 },
  },
])("counts a send in $where through each phase", async ({ place, out, landed }) => {
  const screen = await agentScreen(place);
  const kind = PRODUCT_SEND_KIND.AGENT_MESSAGE;
  const settle = sends({ place, sendKind: kind });

  await screen.commit(out);
  paint();
  vi.advanceTimersByTime(210);
  await settle(true);
  vi.advanceTimersByTime(100);
  await screen.commit(landed);
  paint();

  expect(phases()).toEqual([
    phaseCounted(OPTIMISTIC, 0, kind),
    phaseCounted(ACK, 200, kind),
    phaseCounted(RECONCILED, 300, kind),
  ]);
});

it("lets go of a send that failed, and counts nothing more of it", async () => {
  const screen = await inboxScreen();
  const settle = sends();
  await screen.commit([reply()]);
  await settle(false);
  paint();
  await screen.commit([reply({ createdAt: AT + 90 })]);
  paint();

  expect(phases()).toEqual([]);
  expect(timedSendCount()).toBe(0);
});

it("waits only on the service once its screen is left", async () => {
  const screen = await inboxScreen();
  const settle = sends();
  await screen.leave();
  expect(timedSendCount()).toBe(1);
  await settle(true);

  expect(phases()).toMatchObject([{ send_phase: ACK }]);
  expect(timedSendCount()).toBe(0);
});

it("lets go of a taken send whose screen is left before the service's row draws", async () => {
  const screen = await inboxScreen();
  await sends()(true);
  expect(timedSendCount()).toBe(1);
  await screen.leave();

  expect(timedSendCount()).toBe(0);
});

it("times no send across the app leaving the front", async () => {
  const screen = await inboxScreen();
  const settle = sends();
  await screen.commit([reply()]);

  for (const changed of appChanges) changed();
  paint();
  await settle(true);

  expect(phases()).toEqual([]);
  expect(timedSendCount()).toBe(0);
});
