import { expect, test } from "vitest";
import { SYSTEM_CALL, type SystemCallsNative, systemCalls } from "./system-calls.js";

function phone(
  startCall: SystemCallsNative["startCall"] = async () => true,
  refusals: Partial<Pick<SystemCallsNative, "setCallMuted" | "endCall">> = {},
  offered = true,
) {
  const said: string[] = [];
  let ids = 0;
  let muted = false;
  let appOwned = false;

  const native: SystemCallsNative = {
    startCall: (id, name) => {
      said.push(`start ${id} ${name}`);

      return startCall(id, name);
    },
    setCallMuted: async (id, next) => {
      said.push(`mute ${id} ${next}`);
      calls.onMuted(id, next, "asked");
    },
    finishCallMute: (action, performed) => said.push(`mute ${action} performed ${performed}`),
    endCall: async (id) => {
      said.push(`end ${id}`);
      calls.onEnded(id);
    },
    nameCall: (id, name) => said.push(`name ${id} ${name}`),
    reportCallConnecting: (id) => said.push(`connecting ${id}`),
    reportCallConnected: (id) => said.push(`connected ${id}`),
    reportCallEnded: (id, failed) => said.push(`ended ${id} ${failed}`),
    ...refusals,
  };

  const calls = systemCalls("Agent", {
    native: offered ? native : undefined,
    newId: () => `call-${++ids}`,
    microphoneMuted: () => muted,
    setMicrophoneMuted: (next) => {
      muted = next;
    },
    end: () => said.push("hang up"),
    onAppOwned: (next) => {
      appOwned = next;
    },
    onRefused: (what) => said.push(what),
  });

  return { calls, said, muted: () => muted, appOwned: () => appOwned };
}

const refuse = async () => {
  throw new Error("refused");
};

const settled = () => new Promise((resolve) => setImmediate(resolve));

test("a mute reaches the microphone before the system hears it was performed", async () => {
  const { calls, said, muted } = phone();
  await calls.begin().start();
  calls.setMicrophoneMuted(true);
  expect(muted()).toBe(true);
  calls.onMuted("call-1", false, "system");
  expect(muted()).toBe(false);
  calls.onMuted("call-0", true, "stale");
  expect(muted()).toBe(false);
  expect(said.filter((line) => line.startsWith("mute"))).toEqual([
    "mute call-1 true",
    "mute asked performed true",
    "mute system performed true",
    "mute stale performed false",
  ]);
});

test("a mute the system refuses leaves the microphone as it says", async () => {
  const { calls, said, muted } = phone(undefined, { setCallMuted: refuse });
  await calls.begin().start();
  calls.setMicrophoneMuted(true);
  await settled();
  expect(muted()).toBe(false);
  expect(said).toContain("The system did not mute the call");
});

test("a microphone muted while the system takes the call is muted there too", async () => {
  const { calls, said } = phone();
  const started = calls.begin().start();
  calls.setMicrophoneMuted(true);
  await started;
  expect(said).toEqual([
    "start call-1 Agent",
    "connecting call-1",
    "mute call-1 true",
    "mute asked performed true",
  ]);
});

test("a hang-up from the app or the system ends the call once, when it is performed", async () => {
  const { calls, said } = phone();
  await calls.begin().start();
  calls.end();
  await calls.begin().start();
  calls.onEnded("call-1");
  calls.onEnded("call-2");
  calls.finish(false);
  expect(said.filter((line) => line === "hang up" || line.startsWith("end"))).toEqual([
    "end call-1",
    "hang up",
    "hang up",
  ]);
});

test("a call hung up while the system takes it does not stay on the system's screen", async () => {
  const slow = phone(() => new Promise((resolve) => setImmediate(() => resolve(true))));
  const taking = slow.calls.begin().start();
  await Promise.resolve();
  slow.calls.end();
  expect((await taking).system).toBe(SYSTEM_CALL.REFUSED);
  expect(slow.said).toEqual(["start call-1 Agent", "hang up", "end call-1"]);
});

test("a call hung up before the system is asked never reaches it, nor the next call", async () => {
  const { calls, said } = phone();
  const first = calls.begin();
  calls.leave();
  await calls.begin().start();
  expect((await first.start()).system).toBe(SYSTEM_CALL.REFUSED);
  calls.connected();
  expect(said).toEqual(["start call-2 Agent", "connecting call-2", "connected call-2"]);
});

test("a second call is asked for only once the first has ended", async () => {
  const { calls, said } = phone();
  await calls.begin().start();
  calls.leave();
  await calls.begin().start();
  expect(said).toEqual([
    "start call-1 Agent",
    "connecting call-1",
    "end call-1",
    "start call-2 Agent",
    "connecting call-2",
  ]);
});

test("a hang-up the system refuses still ends the call, and is reported to it", async () => {
  const { calls, said } = phone(undefined, { endCall: refuse });
  await calls.begin().start();
  calls.end();
  await settled();
  expect(said.slice(2)).toEqual([
    "The system did not end the call",
    "ended call-1 false",
    "hang up",
  ]);
});

test("an earlier call's failure leaves the standing one alone", async () => {
  const { calls, said } = phone();
  const first = calls.begin();
  await first.start();
  calls.leave();
  const second = calls.begin();
  await second.start();
  first.finish(true);
  expect(said.some((line) => line.startsWith("ended"))).toBe(false);
  second.finish(true);
  expect(said.at(-1)).toBe("ended call-2 true");
});

test("a call the system refuses is refused, and one it does not offer is the app's own", async () => {
  const cause = new Error("unentitled");

  const refused = phone(async () => {
    throw cause;
  });

  expect(await refused.calls.begin().start()).toEqual({ system: SYSTEM_CALL.REFUSED, cause });
  expect(refused.said).toEqual(["start call-1 Agent", "The system did not take the call"]);

  const inChina = phone(async () => false);
  expect(await inChina.calls.begin().start()).toEqual({ system: SYSTEM_CALL.NOT_OFFERED });
  inChina.calls.setMicrophoneMuted(true);
  expect(inChina.muted()).toBe(true);
  inChina.calls.end();
  expect(inChina.said).toEqual(["start call-1 Agent", "hang up"]);
});

test("a call the system takes is never the app's own, while it is asked or after", async () => {
  const { calls, appOwned } = phone();
  const call = calls.begin();
  expect(appOwned()).toBe(false);
  const taking = call.start();
  expect(appOwned()).toBe(false);
  await taking;
  calls.connected();
  expect(appOwned()).toBe(false);
});

test.each([
  ["the system does not offer calls", phone(async () => false)],
  ["the build has no system calls", phone(undefined, {}, false)],
])("a call is the app's own when %s, until the next is asked for", async (_, own) => {
  await own.calls.begin().start();
  expect(own.appOwned()).toBe(true);
  own.calls.leave();
  own.calls.begin();
  expect(own.appOwned()).toBe(false);
});

test("a call the system refuses, or hung up before it answers, is not the app's own", async () => {
  const refused = phone(refuse);
  await refused.calls.begin().start();
  expect(refused.appOwned()).toBe(false);

  const left = phone(undefined, {}, false);
  const call = left.calls.begin();
  left.calls.leave();
  await call.start();
  expect(left.appOwned()).toBe(false);
});
