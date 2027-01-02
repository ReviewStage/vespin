import * as Sentry from "@sentry/core";
import { ServerRuntimeClient } from "@sentry/core/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  handleSettledPush,
  SETTLED_PUSH_FAILURE,
  SETTLED_PUSH_OUTCOME,
  type SettledPush,
  type SettledPushSeams,
  settledPushTelemetry,
} from "./settled-push-task.js";

const SECRET = "never-reported";

const SETTLED: SettledPush = { data: { data: { kind: "settled", itemId: `item-${SECRET}` } } };

const AGENTS: SettledPush = {
  data: { data: { kind: "agents", state: { name: `member-${SECRET}` } } },
};

const TOOK_MS = 42;

const APP_BUILD = { app_build: "512" };

let sent: unknown[][];

function startSentry(): void {
  const client = new ServerRuntimeClient({
    dsn: "https://public@sentry.invalid/1",
    integrations: [],
    stackParser: () => [],
    transport: () => ({
      send: async (envelope) => {
        for (const item of envelope[1]) sent.push([...item]);

        return { statusCode: 200 };
      },
      flush: async () => true,
    }),
  });

  Sentry.setCurrentClient(client);
  client.init();
  client.addEventProcessor(async (event) => {
    await new Promise((resolve) => setTimeout(resolve, 5));

    return event;
  });
}

function sentOf(type: string): unknown[] {
  return sent.flatMap(([header, body]) =>
    JSON.stringify(header).includes(`"type":"${type}"`) ? [body] : [],
  );
}

function seams(changed: Partial<SettledPushSeams> = {}): SettledPushSeams {
  const times = [1000, 1000 + TOOK_MS];

  return {
    keepAgentsWidget: async () => undefined,
    settleInboxWidget: () => undefined,
    dismissThreadNotifications: async () => undefined,
    telemetry: settledPushTelemetry(Sentry, APP_BUILD),
    now: () => times.shift() ?? Number.NaN,
    ...changed,
  };
}

function refuse(): never {
  throw new Error(`refused token-${SECRET}`);
}

const refuseLater = async () => refuse();

beforeEach(() => {
  sent = [];
  startSentry();
  Sentry.getIsolationScope().setUser({ id: `account-${SECRET}` });
  vi.spyOn(console, "error").mockImplementation((...line) => {
    Sentry.addBreadcrumb({ category: "console", message: line.map(String).join(" ") });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  Sentry.getIsolationScope().setUser(null);
  Sentry.getIsolationScope().clearBreadcrumbs();
});

it.each([
  ["a settled thread", SETTLED, SETTLED_PUSH_OUTCOME.NEW_DATA],
  ["the agents' state", AGENTS, SETTLED_PUSH_OUTCOME.NEW_DATA],
  ["a push of another kind", { data: { data: { title: SECRET } } }, SETTLED_PUSH_OUTCOME.NO_DATA],
  ["a pressed action", { data: { actionIdentifier: SECRET } }, SETTLED_PUSH_OUTCOME.NO_DATA],
])("%s is timed under its outcome, with no error", async (_name, push, outcome) => {
  expect(await handleSettledPush(push, seams())).toBe(outcome);

  const [metric, ...others] = sentOf("trace_metric");

  expect(others).toEqual([]);
  expect(metric).toMatchObject({
    items: [
      {
        name: "ios.settled_push.duration",
        type: "distribution",
        unit: "millisecond",
        value: TOOK_MS,
        attributes: { outcome: { value: outcome }, app_build: { value: "512" } },
      },
    ],
  });
  expect(sentOf("event")).toEqual([]);
  expect(JSON.stringify(sent)).not.toContain(SECRET);
});

it.each([
  [
    SETTLED_PUSH_FAILURE.PAYLOAD,
    { ...SETTLED, error: new Error(SECRET) },
    {},
    SETTLED_PUSH_OUTCOME.FAILED,
  ],
  [
    SETTLED_PUSH_FAILURE.AGENTS_WIDGET,
    AGENTS,
    { keepAgentsWidget: refuseLater },
    SETTLED_PUSH_OUTCOME.FAILED,
  ],
  [
    SETTLED_PUSH_FAILURE.DISMISS,
    SETTLED,
    { dismissThreadNotifications: refuseLater },
    SETTLED_PUSH_OUTCOME.FAILED,
  ],
  [
    SETTLED_PUSH_FAILURE.INBOX_WIDGET,
    SETTLED,
    { settleInboxWidget: refuse },
    SETTLED_PUSH_OUTCOME.NEW_DATA,
  ],
])("a %s failure reaches Sentry naming only its kind", async (failure, push, changed, outcome) => {
  expect(await handleSettledPush(push, seams(changed))).toBe(outcome);

  const [event, ...others] = sentOf("event");

  expect(others).toEqual([]);
  expect(event).toMatchObject({
    tags: { settled_push_failure: failure, app_build: "512" },
    fingerprint: ["ios.settled_push", failure],
  });
  expect(sentOf("trace_metric")).toMatchObject([
    { items: [{ value: TOOK_MS, attributes: { outcome: { value: outcome } } }] },
  ]);
  expect(JSON.stringify(sent)).not.toContain(SECRET);
});

it("returns its outcome when Sentry throws or cannot flush", async () => {
  const throwing = settledPushTelemetry({ ...Sentry, getCurrentScope: refuse }, APP_BUILD);
  const unflushed = settledPushTelemetry({ ...Sentry, flush: refuseLater }, APP_BUILD);
  const dismissThreadNotifications = refuseLater;

  expect(
    await handleSettledPush(SETTLED, seams({ telemetry: throwing, dismissThreadNotifications })),
  ).toBe(SETTLED_PUSH_OUTCOME.FAILED);
  expect(await handleSettledPush(SETTLED, seams({ telemetry: unflushed }))).toBe(
    SETTLED_PUSH_OUTCOME.NEW_DATA,
  );
});
