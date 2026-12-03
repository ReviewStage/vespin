import type { CallAgentLine } from "@repo/features/call-agent-line";
import type { VoiceCallState } from "@repo/features/voice-call-session";
import { CALL_LIVE_WORD, callLineWords } from "@repo/features/voice-call-words";
import { useEffect, useRef } from "react";
import { liveActivityModule } from "./live-activity-module.js";

const CALL_PRESS = {
  MUTE_MICROPHONE: "mute-microphone",
  UNMUTE_MICROPHONE: "unmute-microphone",
  MUTE_SPEAKER: "mute-speaker",
  UNMUTE_SPEAKER: "unmute-speaker",
  END: "end",
} as const;

interface ActivityCall extends VoiceCallState {
  readonly agentName: string;
  readonly agent: CallAgentLine | undefined;
}

interface ActivityPresses {
  readonly setMicrophoneMuted: (muted: boolean) => void;
  readonly setSpeakerMuted: (muted: boolean) => void;
  readonly end: () => void;
}

function contentStateOf(call: ActivityCall): string {
  return JSON.stringify({
    agentName: call.agentName,
    stage: call.stage,
    startedAt: call.startedAt ?? null,
    line: callLineWords(call.stage, call.agent) ?? CALL_LIVE_WORD.LIVE,
    microphoneMuted: call.microphoneMuted,
    speakerMuted: call.speakerMuted,
  });
}

type CallPress = (typeof CALL_PRESS)[keyof typeof CALL_PRESS];

const PRESSED: Record<CallPress, (presses: ActivityPresses) => void> = {
  [CALL_PRESS.MUTE_MICROPHONE]: (presses) => presses.setMicrophoneMuted(true),
  [CALL_PRESS.UNMUTE_MICROPHONE]: (presses) => presses.setMicrophoneMuted(false),
  [CALL_PRESS.MUTE_SPEAKER]: (presses) => presses.setSpeakerMuted(true),
  [CALL_PRESS.UNMUTE_SPEAKER]: (presses) => presses.setSpeakerMuted(false),
  [CALL_PRESS.END]: (presses) => presses.end(),
};

function isCallPress(press: string): press is CallPress {
  return Object.hasOwn(PRESSED, press);
}

export function useCallLiveActivity(
  call: ActivityCall | undefined,
  presses: ActivityPresses,
): void {
  const agentId = call?.agentId;
  const state = call === undefined ? undefined : contentStateOf(call);
  const queue = useRef<Promise<void> | undefined>(undefined);
  const shownFor = useRef<{ readonly agentId: string } | undefined>(undefined);
  const callingAgent = useRef<string | undefined>(undefined);

  useEffect(() => {
    callingAgent.current = agentId;
  }, [agentId]);

  useEffect(() => {
    const module = liveActivityModule;

    const after = (next: () => Promise<void>) => {
      queue.current = (queue.current ?? module.endCall())
        .then(next)
        .catch((cause: unknown) =>
          console.warn("The call's Live Activity could not be set", cause),
        );
    };

    if (agentId === undefined || state === undefined) {
      if (shownFor.current === undefined) return;
      shownFor.current = undefined;

      return after(() => module.endCall());
    }

    if (shownFor.current?.agentId === agentId) return after(() => module.updateCall(state));
    const shown = { agentId };
    shownFor.current = shown;
    after(() =>
      module.startCall(JSON.stringify({ agentId }), state).catch((cause: unknown) => {
        if (shownFor.current === shown) shownFor.current = undefined;
        throw cause;
      }),
    );
  }, [agentId, state]);

  useEffect(() => {
    queue.current ??= liveActivityModule.endCall().catch(() => undefined);

    const subscription = liveActivityModule.addListener("onCallPress", ({ press, agentId: of }) => {
      if (of === callingAgent.current && isCallPress(press)) PRESSED[press](presses);
    });

    return () => subscription.remove();
  }, [presses]);
}
