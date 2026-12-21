import { LID_STATE, MICROPHONE_TRANSPORT, type MicrophoneRoute } from "@repo/settings/microphone";
import { describe, expect, it } from "vitest";
import {
  MICROPHONE_USE,
  type MicrophoneOpener,
  type MicrophoneUse,
  openPreferredMicrophone,
} from "./microphone-choice.js";

const BUILT_IN = { label: "MacBook Pro Microphone", deviceId: "built-in-1" } as const;

const HEADPHONES_LID_OPEN: MicrophoneRoute = {
  defaultTransport: MICROPHONE_TRANSPORT.BLUETOOTH,
  lid: LID_STATE.OPEN,
  builtInName: BUILT_IN.label,
};

// SAFETY: openPreferredMicrophone hands the opened stream back untouched, so the test's stand-in is never read.
const OPENED = {} as MediaStream;

type AskedAudio = Parameters<MicrophoneOpener["open"]>[0];

async function askedFor(
  use: MicrophoneUse,
  route: MicrophoneRoute | undefined,
): Promise<readonly AskedAudio[]> {
  const asked: AskedAudio[] = [];

  await openPreferredMicrophone(
    {
      route: () => Promise.resolve(route),
      enumerate: () => Promise.resolve([{ kind: "audioinput", ...BUILT_IN }]),
      open: (audio) => {
        asked.push(audio);

        return Promise.resolve(OPENED);
      },
    },
    use,
  );

  return asked;
}

describe("openPreferredMicrophone", () => {
  it("opens a call's microphone with the browser's own processing, as OpenAI's browser client does, and leaves dictation's as it was", async () => {
    const dictation = { autoGainControl: true, echoCancellation: false, noiseSuppression: true };

    expect(await askedFor(MICROPHONE_USE.CALL, undefined)).toEqual([true]);

    expect(await askedFor(MICROPHONE_USE.CALL, HEADPHONES_LID_OPEN)).toEqual([
      { deviceId: { exact: BUILT_IN.deviceId } },
    ]);

    expect(await askedFor(MICROPHONE_USE.DICTATION, undefined)).toEqual([dictation]);

    expect(await askedFor(MICROPHONE_USE.DICTATION, HEADPHONES_LID_OPEN)).toEqual([
      { ...dictation, deviceId: { exact: BUILT_IN.deviceId } },
    ]);
  });
});
