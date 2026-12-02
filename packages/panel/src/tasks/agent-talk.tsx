import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  CallComposerControls,
  CONFIRM_LOSS,
  type ComposerTalk,
  ConfirmDialog,
  useConfirmDialog,
} from "@repo/ui";
import { neverBusyAct } from "@repo/ui/confirm-state";
import { type ReactNode, useMemo } from "react";
import { confirmFailure } from "../failure-report.js";
import { useOpenAiKeyMissing, useOpenApiKeys } from "../openai-key.js";
import { type CallWhenStarted, useVoiceCall } from "../voice-call.js";
import type { DictationControl } from "./use-dictation.js";

const SWITCH_QUESTION = {
  title: "End your other call?",
  body: "You are on a call with another agent. Talking to this one ends that call.",
  verb: "End and talk",
  running: "Ending the other call",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
  replayUnmasked: true,
} as const;

export interface TalkInto {
  readonly agentId: string;
  readonly taskId: string | null;
}

export interface NewAgentTalk {
  readonly start: (call: CallWhenStarted) => void;
  readonly starting: boolean;
}

export interface AgentTalk {
  readonly onCall: boolean;
  readonly press: ReactNode;
  readonly talk: ComposerTalk | undefined;
}

export function useAgentTalk(
  into: TalkInto | NewAgentTalk | undefined,
  dictation: DictationControl,
): AgentTalk | undefined {
  const voice = useVoiceCall();
  const keyMissing = useOpenAiKeyMissing();
  const openApiKeys = useOpenApiKeys();
  const { call } = voice;

  const start = () => {
    if (into === undefined) return;

    if (dictation.startedAt !== undefined) dictation.finish();
    else dictation.cancel();

    if (!("start" in into)) return voice.start(into);

    if (keyMissing) return openApiKeys();
    into.start(voice.startWhenStarted());
  };

  const switching = useConfirmDialog(
    { subject: call !== undefined, surfaceOpen: true },
    neverBusyAct(start),
    confirmFailure(FAILURE_SURFACE.VOICE_CALL),
  );

  const switchQuestion = useMemo(
    () => <ConfirmDialog open confirm={switching} question={SWITCH_QUESTION} />,
    [switching],
  );

  if (into === undefined) return undefined;

  const agentId = "start" in into ? undefined : into.agentId;

  const talk = () => {
    if (keyMissing || call === undefined || call.agentId === agentId) return start();
    switching.ask();
  };

  if (call !== undefined && call.agentId === agentId) {
    return {
      onCall: true,
      press: (
        <CallComposerControls
          microphone={{
            muted: call.microphoneMuted,
            onPress: () => voice.setMicrophoneMuted(!call.microphoneMuted),
          }}
          speaker={{
            muted: call.speakerMuted,
            onPress: () => voice.setSpeakerMuted(!call.speakerMuted),
          }}
          levels={voice.levels}
          onEnd={voice.end}
        />
      ),
      talk: undefined,
    };
  }

  return {
    onCall: false,
    press: switchQuestion,
    talk: { keyMissing, disabled: "start" in into && into.starting, onPress: talk },
  };
}
