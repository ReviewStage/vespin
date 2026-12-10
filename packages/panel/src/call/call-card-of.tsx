import { CALL_LIVE_WORD } from "@repo/features/voice-call-words";
import { type StandingCall, VOICE_CALL_STAGE } from "@repo/features/voice-wire";
import type { CallAgent, CallCard, CallStatus } from "@repo/ui";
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

function stageWord(call: StandingCall): string | undefined {
  if (call.stage === VOICE_CALL_STAGE.CONNECTING) return CALL_LIVE_WORD.CONNECTING;

  if (call.stage === VOICE_CALL_STAGE.ENDING) return CALL_LIVE_WORD.ENDING;

  return undefined;
}

function statusOf(call: StandingCall): CallStatus {
  return {
    stageWord: stageWord(call),
    agent: call.agent === undefined ? undefined : { action: call.agent.action },
  };
}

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
    taskName: call.taskName,
    status: statusOf(call),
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
