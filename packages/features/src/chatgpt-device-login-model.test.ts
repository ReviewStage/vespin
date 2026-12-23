import { expect, it } from "vitest";
import {
  type ChatGptDeviceLoginPorts,
  chatGptDeviceLoginModel,
  DEVICE_LOGIN_STANDING,
  type DeviceLoginStanding,
} from "./chatgpt-device-login-model.js";
import { CHATGPT_DEVICE_LOGIN, type ChatGptDeviceStartAnswer } from "./provider-key-wire.js";

type Ports = ChatGptDeviceLoginPorts<string>;

const NEVER = new Promise<never>(() => {});

function loginOf(loginId: string): ChatGptDeviceStartAnswer {
  return {
    loginId,
    userCode: "ABCD-1234",
    verificationUrl: "https://example.com/device",
    intervalSeconds: 5,
    expiresAt: 1,
  };
}

function drive(ports: Partial<Ports>) {
  const canceled: string[] = [];
  const standings: DeviceLoginStanding[] = [];
  let connections = 0;

  const model = chatGptDeviceLoginModel<string>({
    start: async (id) => loginOf(id),
    wait: () => NEVER,
    cancel: ({ loginId }) => canceled.push(loginId),
    shown: (standing) => standings.push(standing),
    ...ports,
  });

  return {
    start: (id: string) =>
      model.start(id, () => {
        connections += 1;
      }),
    stop: model.stop,
    canceled,
    kinds: () => standings.map(({ kind }) => kind),
    last: () => standings.at(-1),
    connections: () => connections,
  };
}

const { STARTING, WAITING, FAILED } = DEVICE_LOGIN_STANDING;

it("shows the code, then connects without canceling the login", async () => {
  const seen = drive({ wait: async () => ({ outcome: CHATGPT_DEVICE_LOGIN.CONNECTED }) });
  seen.start("one");
  await expect.poll(seen.connections).toBe(1);
  seen.stop();
  expect(seen.kinds()).toEqual([STARTING, WAITING]);
  expect(seen.canceled).toEqual([]);
});

it("cancels a login it is stopped or restarted while waiting on", async () => {
  const seen = drive({});
  seen.start("one");
  await expect.poll(seen.kinds).toEqual([STARTING, WAITING]);
  seen.start("two");
  await expect.poll(seen.kinds).toEqual([STARTING, WAITING, STARTING, WAITING]);
  seen.stop();
  expect(seen.canceled).toEqual(["one", "two"]);
});

it("cancels a login that arrives after it was stopped, and never shows it", async () => {
  const seen = drive({});
  seen.start("late");
  seen.stop();
  await expect.poll(() => seen.canceled).toEqual(["late"]);
  expect(seen.kinds()).toEqual([STARTING]);
});

it("says why a login failed", async () => {
  const unstarted = drive({ start: () => Promise.reject(new Error("offline")) });
  unstarted.start("one");
  await expect.poll(unstarted.last).toMatchObject({ kind: FAILED, reason: "start_failed" });

  const unwaited = drive({ wait: () => Promise.reject(new Error("offline")) });
  unwaited.start("one");
  await expect.poll(unwaited.last).toMatchObject({ kind: FAILED, reason: "wait_failed" });

  const refused = drive({
    wait: async () => ({ outcome: CHATGPT_DEVICE_LOGIN.REFUSED, message: "Not this account." }),
  });

  refused.start("one");
  await expect.poll(refused.last).toEqual({
    kind: FAILED,
    words: "Not this account.",
    reason: CHATGPT_DEVICE_LOGIN.REFUSED,
  });
});
