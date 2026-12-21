import { LID_STATE, MICROPHONE_TRANSPORT, type MicrophoneRoute } from "@repo/settings/microphone";

export const MICROPHONE_USE = {
  DICTATION: "dictation",
  CALL: "call",
} as const;

export type MicrophoneUse = (typeof MICROPHONE_USE)[keyof typeof MICROPHONE_USE];

type MicrophoneAudio = true | MediaTrackConstraints;

const MICROPHONE_PROCESSING = {
  [MICROPHONE_USE.DICTATION]: {
    autoGainControl: true,
    echoCancellation: false,
    noiseSuppression: true,
  },
  [MICROPHONE_USE.CALL]: true,
} as const satisfies Record<MicrophoneUse, MicrophoneAudio>;

interface EnumeratedMicrophone {
  kind: string;
  label: string;
  deviceId: string;
}

function preferredBuiltInLabel(route: MicrophoneRoute | undefined): string | undefined {
  if (!route?.builtInName) return undefined;

  if (route.defaultTransport !== MICROPHONE_TRANSPORT.BLUETOOTH) return undefined;

  if (route.lid === LID_STATE.SHUT) return undefined;

  return route.builtInName;
}

function onDevice(processing: MicrophoneAudio, deviceId: string): MediaTrackConstraints {
  const exact = { deviceId: { exact: deviceId } };

  return processing === true ? exact : { ...processing, ...exact };
}

function microphoneConstraints(
  route: MicrophoneRoute | undefined,
  devices: readonly EnumeratedMicrophone[],
  processing: MicrophoneAudio,
): MicrophoneAudio {
  const label = preferredBuiltInLabel(route);

  if (!label) return processing;

  const device = devices.find(
    (candidate) =>
      candidate.kind === "audioinput" &&
      candidate.deviceId !== "" &&
      candidate.label.includes(label),
  );

  if (!device) return processing;

  return onDevice(processing, device.deviceId);
}

export interface MicrophoneOpener {
  route(): Promise<MicrophoneRoute | undefined>;
  enumerate(): Promise<readonly EnumeratedMicrophone[]>;
  open(audio: MicrophoneAudio): Promise<MediaStream>;
}

export async function openPreferredMicrophone(
  opener: MicrophoneOpener,
  use: MicrophoneUse,
): Promise<MediaStream> {
  const processing = MICROPHONE_PROCESSING[use];
  let audio: MicrophoneAudio = processing;

  try {
    const route = await opener.route();

    if (preferredBuiltInLabel(route)) {
      audio = microphoneConstraints(route, await opener.enumerate(), processing);
    }
  } catch {
    audio = processing;
  }

  if (audio === processing) return opener.open(audio);

  try {
    return await opener.open(audio);
  } catch {
    return opener.open(processing);
  }
}
