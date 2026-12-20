import { LID_STATE, MICROPHONE_TRANSPORT, type MicrophoneRoute } from "@repo/settings/microphone";

export const MICROPHONE_USE = {
  DICTATION: "dictation",
  CALL: "call",
} as const;

export type MicrophoneUse = (typeof MICROPHONE_USE)[keyof typeof MICROPHONE_USE];

const MICROPHONE_PROCESSING = {
  [MICROPHONE_USE.DICTATION]: {
    autoGainControl: true,
    echoCancellation: false,
    noiseSuppression: true,
  },
  [MICROPHONE_USE.CALL]: {
    autoGainControl: true,
    echoCancellation: true,
    noiseSuppression: true,
  },
} as const satisfies Record<MicrophoneUse, MediaTrackConstraints>;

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

function microphoneConstraints(
  route: MicrophoneRoute | undefined,
  devices: readonly EnumeratedMicrophone[],
  processing: MediaTrackConstraints,
): MediaTrackConstraints {
  const label = preferredBuiltInLabel(route);

  if (!label) return { ...processing };

  const device = devices.find(
    (candidate) =>
      candidate.kind === "audioinput" &&
      candidate.deviceId !== "" &&
      candidate.label.includes(label),
  );

  if (!device) return { ...processing };

  return { ...processing, deviceId: { exact: device.deviceId } };
}

export interface MicrophoneOpener {
  route(): Promise<MicrophoneRoute | undefined>;
  enumerate(): Promise<readonly EnumeratedMicrophone[]>;
  open(audio: MediaTrackConstraints): Promise<MediaStream>;
}

export async function openPreferredMicrophone(
  opener: MicrophoneOpener,
  use: MicrophoneUse,
): Promise<MediaStream> {
  const processing = MICROPHONE_PROCESSING[use];
  let audio: MediaTrackConstraints = { ...processing };

  try {
    const route = await opener.route();

    if (preferredBuiltInLabel(route)) {
      audio = microphoneConstraints(route, await opener.enumerate(), processing);
    }
  } catch {
    audio = { ...processing };
  }

  if (audio.deviceId === undefined) return opener.open(audio);

  try {
    return await opener.open(audio);
  } catch {
    return opener.open({ ...processing });
  }
}
