import { LID_STATE, MICROPHONE_TRANSPORT, type MicrophoneRoute } from "@repo/settings/microphone";
import { describe, expect, it } from "vitest";
import {
  MICROPHONE_USE,
  type MicrophoneOpener,
  openPreferredMicrophone,
} from "./microphone-choice.js";

const BUILT_IN = { label: "MacBook Pro Microphone", deviceId: "built-in-1" } as const;

// SAFETY: openPreferredMicrophone hands the opened stream back untouched, so the test's stand-in is never read.
const OPENED = {} as MediaStream;

interface WatchedOpener {
  readonly opener: MicrophoneOpener;
  readonly asked: MediaTrackConstraints[];
}

function openerOn(route: MicrophoneRoute | undefined): WatchedOpener {
  const asked: MediaTrackConstraints[] = [];

  return {
    asked,
    opener: {
      route: () => Promise.resolve(route),
      enumerate: () => Promise.resolve([{ kind: "audioinput", ...BUILT_IN }]),
      open: (audio) => {
        asked.push(audio);

        return Promise.resolve(OPENED);
      },
    },
  };
}

describe("openPreferredMicrophone", () => {
  it("opens a call's microphone with echo cancellation, on the default device and on the built-in one, so the agent's voice from the speakers never reaches the call as the developer's", async () => {
    const plain = openerOn(undefined);

    const headphones = openerOn({
      defaultTransport: MICROPHONE_TRANSPORT.BLUETOOTH,
      lid: LID_STATE.OPEN,
      builtInName: "MacBook Pro Microphone",
    });

    await openPreferredMicrophone(plain.opener, MICROPHONE_USE.CALL);
    await openPreferredMicrophone(headphones.opener, MICROPHONE_USE.CALL);

    expect(plain.asked).toEqual([
      { autoGainControl: true, echoCancellation: true, noiseSuppression: true },
    ]);
    expect(headphones.asked).toEqual([
      {
        autoGainControl: true,
        echoCancellation: true,
        noiseSuppression: true,
        deviceId: { exact: BUILT_IN.deviceId },
      },
    ]);
  });
});
