import { expect, it } from "vitest";
import { AGENT_CALL_FAILURE } from "./agent-view.js";
import { FAILURE_FACT } from "./failure-facts.js";
import {
  PLAN_LOGIN_STANDING,
  type PlanLoginPorts,
  type PlanLoginStanding,
  planLoginModel,
} from "./plan-login-model.js";
import {
  PLAN_LOGIN,
  type PlanLoginStartAnswer,
  PROVIDER_KEY_PROVIDER,
} from "./provider-key-wire.js";

const NEVER = new Promise<never>(() => {});

const LOGIN_URL = "https://example.com/oauth/authorize";

function loginOf(loginId: string): PlanLoginStartAnswer {
  return { loginId, intervalSeconds: 3, expiresAt: 1, loginUrl: LOGIN_URL };
}

function drive(ports: Partial<PlanLoginPorts>) {
  const canceled: string[] = [];
  const standings: PlanLoginStanding[] = [];
  let connections = 0;

  const model = planLoginModel({
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    start: async ({ workspaceId }) => loginOf(workspaceId),
    wait: () => NEVER,
    code: async () => ({ outcome: PLAN_LOGIN.CONNECTED }),
    cancel: ({ loginId }) => canceled.push(loginId),
    shown: (standing) => standings.push(standing),
    ...ports,
  });

  return {
    start: (id: string) =>
      model.start({ workspaceId: id }, () => {
        connections += 1;
      }),
    send: model.send,
    stop: model.stop,
    canceled,
    last: () => standings.at(-1),
    connections: () => connections,
  };
}

const { STARTING, AWAITING_CODE, SIGNING_IN, FAILED } = PLAN_LOGIN_STANDING;

it("shows the sign-in link, sends the code once, and connects without canceling the login", async () => {
  const codes: string[] = [];

  const seen = drive({
    code: async ({ code }) => {
      codes.push(code);

      return { outcome: PLAN_LOGIN.CONNECTED };
    },
  });

  seen.start("one");
  await expect.poll(seen.last).toMatchObject({ kind: AWAITING_CODE, loginUrl: LOGIN_URL });
  seen.send("  ");
  seen.send("the-code");
  seen.send("the-code");
  expect(seen.last()).toMatchObject({ kind: AWAITING_CODE, sending: true });
  await expect.poll(seen.connections).toBe(1);
  seen.stop();
  expect(codes).toEqual(["the-code"]);
  expect(seen.canceled).toEqual([]);
});

it("waits for a sandbox still starting to print its link", async () => {
  const seen = drive({
    start: async ({ workspaceId }) => ({ loginId: workspaceId, intervalSeconds: 3, expiresAt: 1 }),
    wait: async () => ({ outcome: PLAN_LOGIN.AWAITING_CODE, loginUrl: LOGIN_URL }),
  });

  seen.start("one");
  expect(seen.last()).toEqual({ kind: STARTING });
  await expect.poll(seen.last).toMatchObject({ kind: AWAITING_CODE, loginUrl: LOGIN_URL });
});

it("cancels a login it is stopped or restarted while waiting on, and one that arrives late", async () => {
  const seen = drive({});
  seen.start("one");
  await expect.poll(seen.last).toMatchObject({ kind: AWAITING_CODE });
  seen.start("two");
  await expect.poll(seen.last).toMatchObject({ kind: AWAITING_CODE });
  seen.start("late");
  seen.stop();
  await expect.poll(() => seen.canceled).toEqual(["one", "two", "late"]);
  expect(seen.last()).toEqual({ kind: STARTING });
});

it("waits on a code whose answer was lost, since it may have reached the login", async () => {
  const waits: string[] = [];

  const seen = drive({
    code: () => Promise.reject(new Error("offline")),
    wait: async ({ since }) => {
      waits.push(since);

      return { outcome: PLAN_LOGIN.CONNECTED };
    },
  });

  seen.start("one");
  await expect.poll(seen.last).toMatchObject({ kind: AWAITING_CODE });
  seen.send("the-code");
  await expect.poll(seen.connections).toBe(1);
  expect(seen.last()).toMatchObject({ kind: AWAITING_CODE, codeFailed: true });
  expect(waits).toEqual([PLAN_LOGIN.AWAITING_CODE]);
});

it("says why a login failed", async () => {
  const cause = { _tag: FAILURE_FACT.HOSTED_UNANSWERED, status: 504 };

  const unstarted = drive({
    start: async () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED, cause }),
  });

  unstarted.start("one");
  await expect.poll(unstarted.last).toMatchObject({ kind: FAILED, reason: "start_failed", cause });

  const refused = drive({
    code: async () => ({ outcome: PLAN_LOGIN.SIGNING_IN }),
    wait: async () => ({ outcome: PLAN_LOGIN.REFUSED }),
  });

  refused.start("one");
  await expect.poll(refused.last).toMatchObject({ kind: AWAITING_CODE });
  refused.send("the-code");
  expect(refused.last()).not.toMatchObject({ kind: SIGNING_IN });
  await expect.poll(refused.last).toMatchObject({
    kind: FAILED,
    words: expect.stringContaining("Claude"),
    reason: PLAN_LOGIN.REFUSED,
  });
});
