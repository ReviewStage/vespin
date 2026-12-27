import type { VoiceCallPeer, VoiceCallPeerEvents } from "@repo/features/voice-call-session";
import type { OpenAILiveWebRTC } from "openai/live/webrtc";

export function liveNegotiation(
  live: Pick<OpenAILiveWebRTC, "connect" | "onConnectionEvent">,
  events: Pick<VoiceCallPeerEvents, "onChannelOpen" | "onChannelClosed" | "onFailed">,
): Pick<VoiceCallPeer, "offer" | "answer"> {
  const offered = Promise.withResolvers<string>();
  const answered = Promise.withResolvers<string>();
  let connecting: Promise<void> | undefined;
  let connected = false;

  live.onConnectionEvent((event) => {
    if (event.type === "state.changed" && event.state === "connected") {
      connected = true;
      events.onChannelOpen();
    }

    if (event.type !== "closed" || !connected) return;

    if (event.reason === "failed") events.onFailed();
    else events.onChannelClosed();
  });

  return {
    offer: () => {
      connecting = live.connect({
        exchangeSdp: (sdp) => {
          offered.resolve(sdp);

          return answered.promise;
        },
      });
      connecting.catch(offered.reject);

      return offered.promise;
    },
    answer: async (sdp) => {
      answered.resolve(sdp);
      await connecting;
    },
  };
}
