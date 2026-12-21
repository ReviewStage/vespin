import { expect, test } from "vitest";
import {
  type VoiceCallPeer,
  type VoiceCallPeerEvents,
  type VoiceCallState,
  voiceCallSession,
} from "./voice-call-session.js";

const CALL_ID = "0b6f3c2a-7d4e-4f1a-9c8b-2e3d4f5a6b7c";

const AGENT = { agentId: "agent-1", taskId: "task-1" } as const;

function call({ video, accepted }: { video: boolean; accepted: boolean }) {
  const sent: unknown[] = [];
  let events: VoiceCallPeerEvents | undefined;
  let state: VoiceCallState | undefined;
  let resumed = 0;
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
          send: (text) => sent.push(JSON.parse(text)),
          closeChannel: () => undefined,
          silenceMicrophone: () => undefined,
          silenceSpeaker: () => undefined,
          videoAccepted: () => accepted,
          release: () => undefined,
        },
      };
    },
    open: async () =>
      video ? { callId: CALL_ID, sdp: "answer", video: true } : { callId: CALL_ID, sdp: "answer" },
    now: () => 1_000,
    onChange: (next) => {
      state = next;
    },
    onFailure: () => undefined,
    onResumed: () => {
      resumed += 1;
    },
  });

  session.start(AGENT);

  return {
    session,
    sent,
    connected,
    hear: (type: string) => events?.onMessage(JSON.stringify({ type })),
    state: () => state,
    resumed: () => resumed,
  };
}

test.each([
  { video: true, accepted: true, shareable: true },
  { video: true, accepted: false, shareable: false },
  { video: false, accepted: true, shareable: false },
])(
  "a call can share only when the service offers video and GPT Live accepts the video line (%o)",
  async ({ video, accepted, shareable }) => {
    const live = call({ video, accepted });
    await live.connected;
    live.hear("session.started");

    expect(live.state()?.video).toBe(shareable);
  },
);

test("an instruction reaches GPT Live only once the session started, as one append with no delegation", async () => {
  const live = call({ video: true, accepted: true });
  await live.connected;

  expect(live.session.instruct({ eventId: "early", content: "Too soon." })).toBe(false);
  live.hear("session.started");

  expect(
    live.session.instruct({ eventId: "event-1", content: "The developer stopped sharing." }),
  ).toBe(true);
  expect(live.sent).toEqual([
    {
      type: "session.instructions.append",
      event_id: "event-1",
      delegation_id: null,
      content: "The developer stopped sharing.",
    },
  ]);
});

test("a wake after the session started asks for the sharing state again, and one before it does not", async () => {
  const live = call({ video: true, accepted: true });
  await live.connected;
  live.hear("session.resumed");
  live.hear("session.started");
  live.hear("session.resumed");

  expect(live.resumed()).toBe(1);
});

test("a call started while another is still connecting shares on its own connection, whichever connects last", async () => {
  const connects: ((screen: string) => void)[] = [];

  const peerOf = (screen: string): VoiceCallPeer<string> => ({
    offer: async () => "offer",
    answer: async () => undefined,
    channelOpen: () => false,
    send: () => undefined,
    closeChannel: () => undefined,
    silenceMicrophone: () => undefined,
    silenceSpeaker: () => undefined,
    screen,
    release: () => undefined,
  });

  const session = voiceCallSession<string>({
    connect: () =>
      new Promise((resolve) => {
        connects.push((screen) => resolve({ peer: peerOf(screen) }));
      }),
    open: async () => ({ callId: CALL_ID, sdp: "answer", video: true }),
    now: () => 1_000,
    onChange: () => undefined,
    onFailure: () => undefined,
  });

  session.start(AGENT);
  session.start({ agentId: "agent-2", taskId: "task-2" });
  connects[1]?.("second call");
  await Promise.resolve();
  connects[0]?.("first call");
  await Promise.resolve();

  expect(session.screen()).toBe("second call");
});
