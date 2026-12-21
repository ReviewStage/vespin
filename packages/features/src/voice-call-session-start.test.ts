import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  VOICE_CALL_CONNECT,
  VOICE_CALL_FAILURE,
  type VoiceCallFailure,
  type VoiceCallPeerEvents,
  type VoiceCallState,
  voiceCallSession,
} from "./voice-call-session.js";
import { VOICE_CALL_STAGE } from "./voice-wire.js";

const CALL_ID = "0b6f3c2a-7d4e-4f1a-9c8b-2e3d4f5a6b7c";

const AGENT = { agentId: "agent-1", taskId: null } as const;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function call() {
  const failures: VoiceCallFailure[] = [];
  let events: VoiceCallPeerEvents | undefined;
  let state: VoiceCallState | undefined;
  let answered: () => void = () => undefined;

  const connected = new Promise<void>((resolve) => {
    answered = resolve;
  });

  const session = voiceCallSession({
    connect: async (given) => {
      events = given;

      return {
        peer: {
          offer: async () => "offer",
          answer: async () => answered(),
          channelOpen: () => true,
          send: () => undefined,
          closeChannel: () => undefined,
          silenceMicrophone: () => undefined,
          silenceSpeaker: () => undefined,
          release: () => undefined,
        },
      };
    },
    open: async () => ({ callId: CALL_ID, sdp: "answer" }),
    now: () => 1_000,
    onChange: (next) => {
      state = next;
    },
    onFailure: (failure) => failures.push(failure),
  });

  session.start(AGENT);

  return {
    connected,
    hear: (type: string) => events?.onMessage(JSON.stringify({ type })),
    closeChannel: () => events?.onChannelClosed(),
    state: () => state,
    failures,
  };
}

test.each([
  {
    name: "GPT Live closes the session",
    end: (live: ReturnType<typeof call>) => live.hear("session.closed"),
  },
  { name: "the channel closes", end: (live: ReturnType<typeof call>) => live.closeChannel() },
  {
    name: "no session starts in time",
    end: () => vi.advanceTimersByTime(VOICE_CALL_CONNECT.STARTED_WITHIN_MS),
  },
])(
  "a call that ends before it is live says it could not be started when $name",
  async ({ end }) => {
    const live = call();
    await live.connected;
    end(live);

    expect(live.state()).toBeUndefined();
    expect(live.failures).toEqual([VOICE_CALL_FAILURE.NOT_STARTED]);
  },
);

test("a live call that closes ends quietly, and its connect deadline passing later says nothing", async () => {
  const live = call();
  await live.connected;
  live.hear("session.started");

  expect(live.state()?.stage).toBe(VOICE_CALL_STAGE.LIVE);
  live.hear("session.closed");
  vi.advanceTimersByTime(VOICE_CALL_CONNECT.STARTED_WITHIN_MS);

  expect(live.state()).toBeUndefined();
  expect(live.failures).toEqual([]);
});
