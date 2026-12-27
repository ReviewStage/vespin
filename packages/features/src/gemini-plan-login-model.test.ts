import { expect, it } from "vitest";
import { GEMINI_PLAN_LOGIN_WORDS } from "./agent-credentials-model.js";
import { AGENT_CALL_FAILURE } from "./agent-view.js";
import {
  GEMINI_LOGIN_STANDING,
  type GeminiLoginStanding,
  type GeminiPlanLoginPorts,
  geminiPlanLoginModel,
} from "./gemini-plan-login-model.js";
import { GEMINI_PLAN_LOGIN, type GeminiPlanLoginStartAnswer } from "./provider-key-wire.js";

const NEVER = new Promise<never>(() => {});
const LOGIN_URL = "https://accounts.example.com/auth";

function loginOf(loginId: string): GeminiPlanLoginStartAnswer {
  return { loginId, intervalSeconds: 3, expiresAt: 1, loginUrl: LOGIN_URL };
}

function drive(ports: Partial<GeminiPlanLoginPorts<string>>) {
  const canceled: string[] = [];
  const sent: string[] = [];
  const standings: GeminiLoginStanding[] = [];
  let connections = 0;

  const { sendCode = () => NEVER, ...rest } = ports;

  const model = geminiPlanLoginModel<string>({
    start: async (id) => loginOf(id),
    wait: () => NEVER,
    sendCode: (code) => {
      sent.push(code.code);

      return sendCode(code);
    },
    cancel: ({ loginId }) => canceled.push(loginId),
    shown: (standing) => standings.push(standing),
    ...rest,
  });

  const last = () => standings.at(-1);

  return {
    ...model,
    start: (id: string) =>
      model.start(id, () => {
        connections += 1;
      }),
    paste: async (code: string) => {
      await expect.poll(() => last()?.kind).toBe(AWAITING_CODE);
      model.change(code);
      model.send();
    },
    canceled,
    sent,
    last,
    connections: () => connections,
  };
}

const { STARTING, AWAITING_CODE, SIGNING_IN, FAILED } = GEMINI_LOGIN_STANDING;

it("waits for a sign-in link, then connects on the code without canceling", async () => {
  const seen = drive({
    start: async (id) => ({ loginId: id, intervalSeconds: 3, expiresAt: 1 }),
    wait: async ({ since }) =>
      since === GEMINI_PLAN_LOGIN.STARTING
        ? { outcome: GEMINI_PLAN_LOGIN.AWAITING_CODE, loginUrl: LOGIN_URL }
        : { outcome: GEMINI_PLAN_LOGIN.CONNECTED },
    sendCode: async () => ({ outcome: GEMINI_PLAN_LOGIN.SIGNING_IN }),
  });

  seen.start("one");
  await seen.paste("4/code");
  await expect.poll(seen.connections).toBe(1);
  seen.stop();
  expect(seen.sent).toEqual(["4/code"]);
  expect(seen.last()).toEqual({ kind: SIGNING_IN });
  expect(seen.canceled).toEqual([]);
});

it("never sends a blank code, or one twice", async () => {
  const seen = drive({});
  seen.start("one");
  await seen.paste("  ");
  await seen.paste("4/code");
  seen.send();
  seen.change("4/other");
  expect(seen.sent).toEqual(["4/code"]);
  expect(seen.last()).toMatchObject({ pasted: "4/code", sending: true });
});

it("keeps saying a code was not sent until another is typed", async () => {
  const seen = drive({ sendCode: () => Promise.reject(new Error("offline")) });
  seen.start("one");
  await seen.paste("4/code");
  await expect.poll(seen.last).toMatchObject({ pasted: "", sending: false, refused: true });
  seen.change("");
  expect(seen.last()).toMatchObject({ refused: true });
  seen.change("4/new");
  expect(seen.last()).toMatchObject({ pasted: "4/new", refused: false });
});

it("cancels a login it is stopped or restarted on, or that arrives after it was stopped", async () => {
  const seen = drive({});
  seen.start("one");
  await expect.poll(() => seen.last()?.kind).toBe(AWAITING_CODE);
  seen.start("two");
  expect(seen.last()).toEqual({ kind: STARTING });
  await expect.poll(() => seen.last()?.kind).toBe(AWAITING_CODE);
  seen.start("late");
  seen.stop();
  await expect.poll(() => seen.canceled).toEqual(["one", "two", "late"]);
  expect(seen.last()).toEqual({ kind: STARTING });
});

it("says why a login failed", async () => {
  const unstarted = drive({ start: () => Promise.reject(new Error("offline")) });
  unstarted.start("one");
  await expect.poll(unstarted.last).toMatchObject({ kind: FAILED, reason: "start_failed" });

  const unsupported = drive({
    start: async () => ({ failure: AGENT_CALL_FAILURE.SANDBOX_UNSUPPORTED }),
  });

  unsupported.start("one");
  await expect
    .poll(unsupported.last)
    .toMatchObject({ kind: FAILED, words: GEMINI_PLAN_LOGIN_WORDS.START_UNSUPPORTED });

  const refused = drive({
    sendCode: async () => ({ outcome: GEMINI_PLAN_LOGIN.REFUSED, message: "Not this account." }),
  });

  refused.start("one");
  await refused.paste("4/code");
  await expect.poll(refused.last).toEqual({
    kind: FAILED,
    words: "Not this account.",
    reason: GEMINI_PLAN_LOGIN.REFUSED,
  });
});
