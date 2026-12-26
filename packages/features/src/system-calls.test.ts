import { expect, test } from "vitest";
import { type SystemCallsNative, systemCalls } from "./system-calls.js";

function phone(
  startCall: SystemCallsNative["startCall"] = async () => true,
  refusals: Partial<Pick<SystemCallsNative, "setCallMuted" | "endCall">> = {},
) {
  const said: string[] = [];
  let ids = 0;
  let muted = false;

  const calls = systemCalls("Agent", {
    native: {
      startCall: (id, name) => {
        said.push(`start ${id} ${name}`);

        return startCall(id, name);
      },
      setCallMuted: async (id, next) => {
        said.push(`mute ${id} ${next}`);
        calls.onMuted(id, next);
      },
      endCall: async (id) => {
        said.push(`end ${id}`);
        calls.onEnded(id);
      },
      nameCall: (id, name) => said.push(`name ${id} ${name}`),
      reportCallConnecting: (id) => said.push(`connecting ${id}`),
      reportCallConnected: (id) => said.push(`connected ${id}`),
      reportCallEnded: (id, failed) => said.push(`ended ${id} ${failed}`),
      ...refusals,
    },
    newId: () => `call-${++ids}`,
    microphoneMuted: () => muted,
    setMicrophoneMuted: (next) => {
      muted = next;
    },
    end: () => said.push("hang up"),
    onRefused: (what) => said.push(what),
  });

  return { calls, said, muted: () => muted };
}

const unheard = () => undefined;

test("a mute reaches the microphone once, whether the app or the system asked", async () => {
  const { calls, said, muted } = phone();
  await calls.start(unheard);
  calls.setMicrophoneMuted(true);
  expect(muted()).toBe(true);
  calls.onMuted("call-1", false);
  expect(muted()).toBe(false);
  expect(said.filter((line) => line.startsWith("mute"))).toEqual(["mute call-1 true"]);
});

test("a microphone muted while the system takes the call is muted there too", async () => {
  const { calls, said } = phone();
  const started = calls.start(unheard);
  calls.setMicrophoneMuted(true);
  await started;
  expect(said).toEqual(["start call-1 Agent", "connecting call-1", "mute call-1 true"]);
});

test("the system's hang-up ends the call once, and the app's is not heard back", async () => {
  const { calls, said } = phone();
  await calls.start(unheard);
  calls.end();
  await calls.start(unheard);
  calls.onEnded("call-1");
  calls.onEnded("call-2");
  calls.end();
  expect(said.filter((line) => line === "hang up" || line.startsWith("end"))).toEqual([
    "end call-1",
    "hang up",
  ]);
});

test("a call hung up while the system takes it does not stay on the system's screen", async () => {
  const { calls, said } = phone();
  const started = calls.start(unheard);
  calls.end();
  await started;
  expect(said).toEqual(["start call-1 Agent", "end call-1"]);
});

test("a second call is asked for only once the first, still being taken, has ended", async () => {
  const { calls, said } = phone();
  const first = calls.start(unheard);
  calls.end();
  await calls.start(unheard);
  await first;
  expect(said).toEqual([
    "start call-1 Agent",
    "end call-1",
    "start call-2 Agent",
    "connecting call-2",
  ]);
});

test("a hang-up the system refuses is reported to it as ended", async () => {
  const { calls, said } = phone(undefined, {
    endCall: async () => {
      throw new Error("refused");
    },
  });

  await calls.start(unheard);
  calls.end();
  await calls.start(unheard);
  expect(said).toEqual([
    "start call-1 Agent",
    "connecting call-1",
    "The system did not end the call",
    "ended call-1 false",
    "start call-2 Agent",
    "connecting call-2",
  ]);
});

test("a mute refused late undoes neither a newer choice nor the next call's", async () => {
  const refuse: (() => void)[] = [];

  const { calls, muted } = phone(undefined, {
    setCallMuted: (_id, next) =>
      next
        ? new Promise((_resolve, reject) => refuse.push(() => reject(new Error("refused"))))
        : Promise.resolve(),
  });

  const settled = () => new Promise((resolve) => setImmediate(resolve));

  await calls.start(unheard);
  calls.setMicrophoneMuted(true);
  calls.setMicrophoneMuted(false);
  calls.onMuted("call-1", false);
  refuse[0]?.();
  await settled();
  expect(muted()).toBe(false);

  calls.setMicrophoneMuted(true);
  calls.end();
  await calls.start(unheard);
  refuse[1]?.();
  await settled();
  expect(muted()).toBe(false);
});

test("a late release of an earlier call leaves the standing one alone", async () => {
  const { calls, said } = phone();
  const first = await calls.start(unheard);
  calls.end();
  await calls.start(unheard);
  first?.finish(false);
  expect(said.some((line) => line.startsWith("ended"))).toBe(false);
});

test("a call the system refuses or does not offer goes on as the app's own", async () => {
  const refused = phone(async () => {
    throw new Error("unentitled");
  });

  expect(await refused.calls.start(unheard)).toBeUndefined();
  refused.calls.setMicrophoneMuted(true);
  expect(refused.muted()).toBe(true);
  expect(refused.said).toEqual(["start call-1 Agent", "The system did not take the call"]);

  const inChina = phone(async () => false);
  expect(await inChina.calls.start(unheard)).toBeUndefined();
  expect(inChina.said).toEqual(["start call-1 Agent"]);
});
