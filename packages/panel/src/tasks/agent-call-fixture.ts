import type { ACT_KIND } from "@repo/host/acts";
import type { PortActResult } from "@repo/host/contract";

type VoiceOpened = PortActResult<typeof ACT_KIND.VOICE_OPEN>;

const FIXTURE_CALL_ID = "5e2b7c1a-3d4f-4a6b-8c9d-0e1f2a3b4c5d";

const SESSION_STARTED = JSON.stringify({ type: "session.started" });

const GATHERED = "complete";

let standing: RTCPeerConnection | undefined;

function gathered(model: RTCPeerConnection): Promise<void> {
  if (model.iceGatheringState === GATHERED) return Promise.resolve();

  return new Promise((resolve) => {
    model.addEventListener("icegatheringstatechange", () => {
      if (model.iceGatheringState === GATHERED) resolve();
    });
  });
}

export async function loopbackVoiceOpen(sdp: string): Promise<VoiceOpened> {
  standing?.close();
  const model = new RTCPeerConnection();
  standing = model;

  model.ondatachannel = ({ channel }) => {
    channel.onopen = () => channel.send(SESSION_STARTED);
  };

  await model.setRemoteDescription({ type: "offer", sdp });
  await model.setLocalDescription(await model.createAnswer());
  await gathered(model);

  return { callId: FIXTURE_CALL_ID, sdp: model.localDescription?.sdp ?? "", video: true };
}
