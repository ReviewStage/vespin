import { expect, test } from "vitest";
import { voiceCallSession } from "./voice-call-session.js";

test("an instruction reaches GPT Live as one session.instructions.append with no delegation", async () => {
  const sent: unknown[] = [];
  let answered: () => void = () => undefined;

  const connected = new Promise<void>((resolve) => {
    answered = resolve;
  });

  const session = voiceCallSession({
    connect: async () => ({
      peer: {
        offer: async () => "offer",
        answer: async () => answered(),
        channelOpen: () => true,
        send: (text) => sent.push(JSON.parse(text)),
        closeChannel: () => undefined,
        silenceMicrophone: () => undefined,
        silenceSpeaker: () => undefined,
        release: () => undefined,
      },
    }),
    open: async () => ({ callId: "0b6f3c2a-7d4e-4f1a-9c8b-2e3d4f5a6b7c", sdp: "answer" }),
    now: () => 1_000,
    onChange: () => undefined,
    onFailure: () => undefined,
  });

  session.start({ agentId: "agent-1", taskId: "task-1" });
  await connected;
  session.instruct({ eventId: "event-1", content: "The developer stopped sharing." });

  expect(sent).toEqual([
    {
      type: "session.instructions.append",
      event_id: "event-1",
      delegation_id: null,
      content: "The developer stopped sharing.",
    },
  ]);
});
