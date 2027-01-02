import type { VoiceCallSessionSeams } from "@repo/features/voice-call-session";
import { launchFixtureProfile } from "./launch-arguments.js";

const FIXTURE_CONNECT_MS = 6_000;

const FIXTURE_CALL: Pick<VoiceCallSessionSeams, "connect" | "open"> = {
  connect: async (events) => {
    let live: ReturnType<typeof setTimeout> | undefined;

    return {
      peer: {
        offer: async () => "",
        answer: async () => {
          live = setTimeout(() => events.onEvent("session.started"), FIXTURE_CONNECT_MS);
        },
        channelOpen: () => true,
        send: () => undefined,
        closeChannel: () => queueMicrotask(events.onChannelClosed),
        silenceMicrophone: () => undefined,
        silenceSpeaker: () => undefined,
        release: () => clearTimeout(live),
      },
    };
  },
  open: async () => ({ callId: "fixture-call", sdp: "" }),
};

export const fixtureCall = launchFixtureProfile() === undefined ? undefined : FIXTURE_CALL;
