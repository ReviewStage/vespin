// @vitest-environment jsdom

import { ORPCError } from "@orpc/client";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { productEventFromWire } from "@repo/features/analytics";
import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import { ACT_KIND } from "@repo/host/acts";
import { ACT_ERROR, type PortActKind } from "@repo/host/contract";
import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import type { ActVariables } from "./act.js";
import { actMutation, sendMutation } from "./act-mutations.js";
import { fakeActPort } from "./testing/app-bridge.js";
import { fakeAppPlatform } from "./testing/app-platform.js";
import { stateWith } from "./testing/app-state.js";
import { appStateQuery } from "./use-app-state.js";

const SECRET = "the launch code is 0000";

const ID = "4b1c6f0e-2f0a-4c1e-9d1a-0c2b9e1f7a3d";

const MESSAGE = { agentId: ID, text: SECRET, clientKey: ID };

const POST = { itemId: ID, text: SECRET, clientKey: ID };

interface Answer {
  readonly agent?: { readonly title?: string };
  readonly item?: { readonly id?: string };
  readonly queued?: true;
  readonly taken?: boolean;
  readonly txid?: string;
  readonly failure?: string;
  readonly cause?: FailureFacts;
}

const counted: {
  readonly name: string;
  readonly properties: Readonly<Record<string, string | number>>;
}[] = [];

const uninstall = fakeAppPlatform({
  recordSurfaceEvent: (name, properties) => counted.push({ name, properties }),
});

afterEach(() => {
  counted.length = 0;
  vi.restoreAllMocks();
});

afterAll(uninstall);

function clientAt(network: { online: boolean; reachable: boolean }): QueryClient {
  const client = new QueryClient();
  client.setQueryData(appStateQuery.queryKey, stateWith({}, { network }));

  return client;
}

const CONNECTED = { online: true, reachable: true };

async function sent<Kind extends PortActKind>(
  kind: Kind,
  variables: ActVariables<Kind>,
  answer: () => Promise<Answer>,
  client = clientAt(CONNECTED),
): Promise<void> {
  // SAFETY: each case answers what its act answers, cut to the fields the count reads.
  fakeActPort({ [kind]: answer } as Parameters<typeof fakeActPort>[0]);
  await new MutationObserver(client, actMutation(kind)).mutate(variables).catch(() => undefined);
}

function result(kind: string, outcome: string, ms = 0) {
  return {
    name: "send:result",
    properties: { send_kind: kind, send_outcome: outcome, send_ms: ms },
  };
}

const failed = (cause?: FailureFacts) => () =>
  Promise.resolve({
    failure: AGENT_CALL_FAILURE.UNANSWERED,
    ...(cause === undefined ? undefined : { cause }),
  });

const UNANSWERED = { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: "network" } as const;

test.each<[string, () => Promise<Answer>]>([
  ["ok", () => Promise.resolve({ agent: { title: SECRET } })],
  ["ok", () => Promise.resolve({ agent: { title: SECRET }, queued: true })],
  ["network", failed({ ...UNANSWERED, errorName: "TypeError", reason: SECRET })],
  ["timeout", failed({ ...UNANSWERED, errorName: "TimeoutError", reason: SECRET })],
  ["refused", failed({ _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: SECRET })],
  ["refused", () => Promise.resolve({ failure: AGENT_CALL_FAILURE.NOT_FOUND })],
  ["refused", () => Promise.reject(new ORPCError(ACT_ERROR.REFUSED, { message: SECRET }))],
  ["offline_queued", failed()],
])("an agent message's send is counted %s by what the host answered", async (outcome, answer) => {
  await sent(ACT_KIND.AGENTS_MESSAGE, MESSAGE, answer);

  expect(counted).toEqual([result("agent_message", outcome)]);
  expect(JSON.stringify(counted)).not.toContain(SECRET);
  expect(JSON.stringify(counted)).not.toContain(ID);
});

test("a send that never reached the host is counted as a network failure", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await sent(ACT_KIND.AGENTS_MESSAGE, MESSAGE, () => Promise.reject(new Error(SECRET)));

  expect(counted).toEqual([result("agent_message", "network")]);
});

test("each act that sends words counts as the kind the service counts it", async () => {
  const taken = () => Promise.resolve({ item: {}, taken: true, txid: "1" });
  await sent(ACT_KIND.AGENTS_CHAT_SEND, MESSAGE, () => Promise.resolve({ agent: {} }));
  await sent(ACT_KIND.AGENTS_INBOX_MESSAGE, POST, () => Promise.resolve({ item: {} }));
  await sent(
    ACT_KIND.AGENTS_INBOX_MESSAGE,
    { ...POST, answers: { ask: ID, reply: "approved" } },
    () => Promise.resolve({ item: {} }),
  );
  await sent(
    ACT_KIND.AGENTS_INBOX_ANSWER,
    { itemId: ID, revision: 1, reply: "acknowledged", clientKey: ID },
    taken,
  );
  await sent(ACT_KIND.AGENTS_STOP, { agentId: ID }, () => Promise.resolve({ agent: {} }));

  expect(counted).toEqual([
    result("agent_message", "ok"),
    result("thread_post", "ok"),
    result("inbox_answer", "ok"),
    result("inbox_answer", "ok"),
  ]);
});

test("an acknowledgement counts as queued when the outbox answered it, and refused when another answer stood", async () => {
  const nod = { itemId: ID, revision: 1, reply: "acknowledged", clientKey: ID } as const;
  await sent(ACT_KIND.AGENTS_INBOX_ANSWER, nod, () => Promise.resolve({ item: {}, taken: true }));
  await sent(ACT_KIND.AGENTS_INBOX_ANSWER, nod, () => Promise.resolve({ item: {}, taken: false }));

  expect(counted).toEqual([
    result("inbox_answer", "offline_queued"),
    result("inbox_answer", "refused"),
  ]);
});

test.each([
  { online: false, reachable: true },
  { online: true, reachable: false },
])("a send pressed offline is counted once, while it still waits", async (network) => {
  let deliver: ((answer: Answer) => void) | undefined;

  const sending = sent(
    ACT_KIND.AGENTS_INBOX_MESSAGE,
    POST,
    () =>
      new Promise<Answer>((resolve) => {
        deliver = resolve;
      }),
    clientAt(network),
  );

  await vi.waitFor(() => expect(deliver).toBeDefined());
  expect(counted).toEqual([result("thread_post", "offline_queued")]);
  deliver?.({ item: {} });
  await sending;
  expect(counted).toHaveLength(1);
});

test("a traced send counts its wait on a rung, as an event the service reads", async () => {
  vi.spyOn(performance, "now").mockReturnValueOnce(1_000).mockReturnValue(3_640);
  fakeActPort({ [ACT_KIND.AGENTS_MESSAGE]: () => Promise.resolve({ failure: "not-found" }) });
  const mutation = sendMutation(ACT_KIND.AGENTS_MESSAGE, () => undefined);
  await new MutationObserver(clientAt(CONNECTED), mutation).mutate(MESSAGE);

  expect(counted).toEqual([result("agent_message", "refused", 2_000)]);
  const event = { ...result("agent_message", "refused", 2_000), at: 1 };
  expect(productEventFromWire(event)).toEqual(event);
});
