import type { StandingCall } from "@repo/features/voice-wire";
import type { CallAgent, CallCard } from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE } from "@repo/ui/actor-model";
import type { ComponentProps } from "react";
import { ActorMark } from "../actor-ref.js";

export interface CallCardPresses {
  readonly setMicrophoneMuted: (muted: boolean) => void;
  readonly setSpeakerMuted: (muted: boolean) => void;
  readonly end: () => void;
  readonly open: () => void;
}

export type CallCardOf = Omit<ComponentProps<typeof CallCard>, "surface">;

function agentOf(call: StandingCall): CallAgent {
  const actor = {
    kind: ACTOR_KIND.AGENT,
    name: call.agentName,
    provider: call.provider,
    ...(call.face === undefined ? undefined : { face: call.face }),
    state: call.agent === undefined ? ACTOR_STATE.REST : ACTOR_STATE.WORKING,
  };

  return { name: call.agentName, tile: <ActorMark actor={actor} /> };
}

export function callCardOf(call: StandingCall, presses: CallCardPresses): CallCardOf {
  return {
    agent: agentOf(call),
    microphone: {
      muted: call.microphoneMuted,
      onPress: () => presses.setMicrophoneMuted(!call.microphoneMuted),
    },
    speaker: {
      muted: call.speakerMuted,
      onPress: () => presses.setSpeakerMuted(!call.speakerMuted),
    },
    onReturn: presses.open,
    onEnd: presses.end,
  };
}
