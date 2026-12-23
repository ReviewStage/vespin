import { ACT_KIND } from "@repo/host/acts";
import { HOST_CAPABILITY } from "@repo/settings";
import { MICROPHONE_STATUS } from "@repo/settings/microphone";
import { appSettingsView } from "@repo/settings/wire";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { actMutation } from "../act-mutations.js";
import { appPlatform } from "../app-platform.js";
import { appStateQuery, selectCapability } from "../use-app-state.js";
import { openPreferredMicrophone } from "./microphone-choice.js";

export const MICROPHONE_REFUSAL = {
  DENIED: "denied",
  FAILED: "failed",
} as const;

type MicrophoneRefusal = (typeof MICROPHONE_REFUSAL)[keyof typeof MICROPHONE_REFUSAL];

export type OpenedMicrophone =
  | { readonly stream: MediaStream }
  | { readonly refused: MicrophoneRefusal; readonly cause: unknown };

const BROWSER_DENIED_NOTE = "Allow the microphone in your browser and system settings.";

export function microphoneDeniedNote(inApp: string): string {
  return appPlatform().browserTab === true ? BROWSER_DENIED_NOTE : inApp;
}

const REFUSAL_BY_ERROR_NAME: ReadonlyMap<string, MicrophoneRefusal> = new Map([
  ["NotAllowedError", MICROPHONE_REFUSAL.DENIED],
  ["SecurityError", MICROPHONE_REFUSAL.DENIED],
  ["NotFoundError", MICROPHONE_REFUSAL.FAILED],
  ["NotReadableError", MICROPHONE_REFUSAL.FAILED],
]);

function refusedOpening(cause: unknown): Extract<OpenedMicrophone, { refused: unknown }> {
  const name = cause instanceof DOMException ? cause.name : "";
  const refused = REFUSAL_BY_ERROR_NAME.get(name);

  return refused === undefined
    ? { refused: MICROPHONE_REFUSAL.FAILED, cause }
    : { refused, cause: { failure: name } };
}

export function useOpenMicrophone(
  audioOf?: (chosen: MediaTrackConstraints) => true | MediaTrackConstraints,
): () => Promise<OpenedMicrophone> {
  const { mutateAsync: askMicrophone } = useMutation(actMutation(ACT_KIND.MICROPHONE_REQUEST));
  const { mutateAsync: routeMicrophone } = useMutation(actMutation(ACT_KIND.MICROPHONE_ROUTE));
  const queryClient = useQueryClient();

  return async () => {
    const state = queryClient.getQueryData(appStateQuery.queryKey);
    const routed = state !== undefined && selectCapability(HOST_CAPABILITY.MICROPHONE)(state);
    const known = state?.audio.microphoneStatus ?? MICROPHONE_STATUS.NOT_DETERMINED;

    const status =
      routed && known === MICROPHONE_STATUS.NOT_DETERMINED
        ? await askMicrophone().catch(() => MICROPHONE_STATUS.UNKNOWN)
        : known;

    if (status === MICROPHONE_STATUS.DENIED || status === MICROPHONE_STATUS.RESTRICTED) {
      return { refused: MICROPHONE_REFUSAL.DENIED, cause: { failure: status } };
    }

    return openPreferredMicrophone({
      route: () => {
        const stored = queryClient.getQueryData(appStateQuery.queryKey)?.settings;

        return routed && (stored === undefined || appSettingsView(stored).preferBuiltInMicrophone)
          ? routeMicrophone()
          : Promise.resolve(undefined);
      },
      enumerate: () => navigator.mediaDevices.enumerateDevices(),
      open: (audio) =>
        navigator.mediaDevices.getUserMedia({ audio: audioOf?.(audio) ?? audio, video: false }),
    }).then((stream) => ({ stream }), refusedOpening);
  };
}
