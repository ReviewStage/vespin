import { ORPCError } from "@orpc/client";
import { type ProductEvent, productEventFromWire } from "@repo/features/analytics";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { ACT_KIND } from "@repo/host/acts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { watchJourneysOver } from "./journey-results.js";

const SECRET = "the launch code is 0000";
const ID = "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d";

const UNANSWERED = { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: "network", reason: SECRET };

const READ = { itemId: ID, unread: false };
const RESOLVE = { itemId: ID, revision: 1, clientKey: ID };
const CREATE = { name: SECRET, workspaceId: ID };

const MARKED = { id: ID, unread: false };
const CLOSED = { item: { title: SECRET }, taken: true };
const STARTED = { taskId: ID };

let captured: ProductEvent[] = [];
let online = true;

beforeEach(() => {
  captured = [];
  online = true;
  vi.spyOn(performance, "now").mockReturnValue(0);
});

afterEach(() => {
  vi.restoreAllMocks();

  for (const event of captured) expect(productEventFromWire({ ...event })).toEqual(event);
  expect(JSON.stringify(captured)).not.toContain(SECRET);
  expect(JSON.stringify(captured)).not.toContain(ID);
});

function act<Input, Answer>(kind: string, input: Input, answer: () => Promise<Answer>) {
  const watch = watchJourneysOver({
    capture: (event) => captured.push(event),
    connected: () => online,
    build: { app_build: "412" },
  });

  return watch({ call: answer }).call([kind], input, { context: {} });
}

const told = () => captured.map(({ name, properties }) => ({ name, ...properties }));

function ended(journey: string, outcome: string, ms = 0) {
  return {
    name: "journey:end",
    journey,
    journey_outcome: outcome,
    journey_ms: ms,
    app_build: "412",
  };
}

const JOURNEYS = [
  [
    "item_read",
    ACT_KIND.AGENTS_INBOX_READ_STATE,
    READ,
    { landed: MARKED, kept: { ...MARKED, waiting: true } },
  ],
  [
    "item_resolve",
    ACT_KIND.AGENTS_INBOX_CLOSE,
    RESOLVE,
    { landed: { ...CLOSED, txid: "1" }, kept: CLOSED },
  ],
  [
    "task_create",
    ACT_KIND.TASKS_START,
    CREATE,
    { landed: STARTED, kept: { ...STARTED, waiting: true } },
  ],
] as const;

it.each(JOURNEYS)(
  "counts %s by what the host answered, on a rung",
  async (journey, kind, input, { landed, kept }) => {
    vi.spyOn(performance, "now").mockReturnValueOnce(0).mockReturnValueOnce(1_340);

    expect(await act(kind, input, async () => landed)).toBe(landed);
    await act(kind, input, async () => kept);
    await act(kind, input, async () => ({ failure: "unanswered", cause: UNANSWERED }));
    await act(kind, input, async () => ({
      failure: "unanswered",
      cause: { ...UNANSWERED, errorName: "TimeoutError" },
    }));
    await act(kind, input, async () => ({ failure: "unanswered" }));
    await act(kind, input, async () => ({ failure: "not-found" }));

    expect(told()).toEqual([
      ended(journey, "ok", 1_000),
      ended(journey, "offline_queued"),
      ended(journey, "network"),
      ended(journey, "timeout"),
      ended(journey, "network"),
      ended(journey, "refused"),
    ]);
  },
);

it("counts a resolve another answer beat as refused", async () => {
  await act(ACT_KIND.AGENTS_INBOX_CLOSE, RESOLVE, async () => ({ ...CLOSED, taken: false }));

  expect(told()).toEqual([ended("item_resolve", "refused")]);
});

it.each(JOURNEYS)(
  "counts %s pressed offline once, while it still waits",
  async (journey, kind, input, { landed }) => {
    online = false;
    let deliver: (answer: typeof landed) => void = () => undefined;

    const waiting = act(kind, input, () => new Promise((resolve) => (deliver = resolve)));
    expect(told()).toEqual([ended(journey, "offline_queued")]);

    deliver(landed);
    await waiting;
    expect(told()).toHaveLength(1);
  },
);

it("passes a thrown error through and tells a refusal from a lost answer", async () => {
  const refusal = new ORPCError("REFUSED", { message: SECRET });
  const lost = new Error(SECRET);

  await expect(act(ACT_KIND.TASKS_START, CREATE, () => Promise.reject(refusal))).rejects.toBe(
    refusal,
  );
  await expect(act(ACT_KIND.TASKS_START, CREATE, () => Promise.reject(lost))).rejects.toBe(lost);

  expect(told()).toEqual([ended("task_create", "refused"), ended("task_create", "network")]);
});

it("counts each send as send:result, a failed one too", async () => {
  const message = { agentId: ID, text: SECRET, clientKey: ID };
  const post = { itemId: ID, text: SECRET, clientKey: ID };
  const landed = async () => ({ agent: { title: SECRET } });

  await act(ACT_KIND.AGENTS_CHAT_SEND, message, landed);
  await act(ACT_KIND.AGENTS_MESSAGE, message, async () => ({
    failure: "unanswered",
    cause: UNANSWERED,
  }));
  await act(ACT_KIND.AGENTS_INBOX_MESSAGE, post, landed);
  await act(ACT_KIND.AGENTS_INBOX_MESSAGE, { ...post, answers: { ask: ID } }, landed);

  const result = (send_kind: string, send_outcome: string) => ({
    name: "send:result",
    send_kind,
    send_outcome,
    send_ms: 0,
    app_build: "412",
  });

  expect(told()).toEqual([
    result("agent_message", "ok"),
    result("agent_message", "network"),
    result("thread_post", "ok"),
    result("inbox_answer", "ok"),
  ]);
});

it("counts nothing for a mark as unread or an act that is no journey", async () => {
  await act(ACT_KIND.AGENTS_INBOX_READ_STATE, { ...READ, unread: true }, async () => MARKED);
  await act(ACT_KIND.AGENTS_STOP, { agentId: ID }, async () => MARKED);

  expect(captured).toEqual([]);
});
