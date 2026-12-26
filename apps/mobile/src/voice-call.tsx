import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { callRefusalWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE, TRANSCRIPT_KIND } from "@repo/features/agent-view";
import { type CallAgentLine, callAgentLine } from "@repo/features/call-agent-line";
import type { ManagerFace } from "@repo/features/manager-face";
import { agentName, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { type SystemCalls, systemCalls } from "@repo/features/system-calls";
import {
  VOICE_CALL_FAILURE,
  VOICE_EVENTS_CHANNEL,
  type VoiceCallConnected,
  type VoiceCallFailure,
  type VoiceCallInto,
  type VoiceCallPeer,
  type VoiceCallPeerEvents,
  type VoiceCallSession,
  type VoiceCallState,
  voiceCallSession,
} from "@repo/features/voice-call-session";
import { callLineWords } from "@repo/features/voice-call-words";
import { VOICE_CALL_STAGE, type VoiceCallStage } from "@repo/features/voice-wire";
import { DEFAULT_LIVE_VOICE } from "@repo/features/voices";
import { ACT_KIND } from "@repo/host/acts";
import { selectAppSettingsView, selectTranscript } from "@repo/host/app-state-reads";
import {
  alertFailure,
  BUZZ,
  buzz,
  COMPOSER_CALL,
  type ComposerCall,
  type StandingCallCard,
} from "@repo/ui-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { MediaStream } from "react-native-webrtc";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs, useHostFollow } from "./host/host-provider.js";
import { useCallLiveActivity } from "./live-activity/call-activity.js";
import { useAgentRow, useTaskRow } from "./tasks/task-windows.js";
import { voiceAudioModule } from "./voice-audio-module.js";

const VOICE_CALL_NOTE = {
  [VOICE_CALL_FAILURE.MICROPHONE_DENIED]: `The microphone is not allowed. Allow it in Settings › ${PRODUCT_NAME} › Microphone.`,
  [VOICE_CALL_FAILURE.MICROPHONE_FAILED]: "The microphone could not be opened.",
  [VOICE_CALL_FAILURE.OPENAI_KEY_MISSING]:
    "Add an OpenAI API key in Settings › Agents to talk with an agent.",
  [VOICE_CALL_FAILURE.NOT_STARTED]: "The call could not be started.",
  [VOICE_CALL_FAILURE.DROPPED]: "The call dropped.",
} as const satisfies Record<VoiceCallFailure, string>;

const MICROPHONE_DENIED_NAMES: ReadonlySet<string> = new Set(["SecurityError", "NotAllowedError"]);

const UNNAMED_AGENT = "Agent";

interface StandingVoiceCall extends VoiceCallState {
  readonly agentName: string;
  readonly provider: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
  readonly taskName: string | undefined;
  readonly agent: CallAgentLine | undefined;
}

interface PhoneVoiceCall {
  readonly offered: boolean;
  readonly call: StandingVoiceCall | undefined;
  readonly start: (into: VoiceCallInto) => void;
  readonly startWhenStarted: () => (into: VoiceCallInto | undefined) => void;
  readonly end: () => void;
  readonly setMicrophoneMuted: (muted: boolean) => void;
  readonly setSpeakerMuted: (muted: boolean) => void;
}

const NO_CALL: PhoneVoiceCall = {
  offered: false,
  call: undefined,
  start: () => undefined,
  startWhenStarted: () => () => undefined,
  end: () => undefined,
  setMicrophoneMuted: () => undefined,
  setSpeakerMuted: () => undefined,
};

const VoiceCallContext = createContext<PhoneVoiceCall>(NO_CALL);

type WebRtcModule = typeof import("react-native-webrtc");

async function openMicrophone(
  mediaDevices: WebRtcModule["mediaDevices"],
): Promise<{ readonly stream: MediaStream } | Extract<VoiceCallConnected, { refused: unknown }>> {
  try {
    return { stream: await mediaDevices.getUserMedia({ audio: true, video: false }) };
  } catch (cause) {
    const name = cause instanceof Object && "name" in cause ? String(cause.name) : "";

    return {
      refused: MICROPHONE_DENIED_NAMES.has(name)
        ? VOICE_CALL_FAILURE.MICROPHONE_DENIED
        : VOICE_CALL_FAILURE.MICROPHONE_FAILED,
      cause,
    };
  }
}

async function connect(
  events: VoiceCallPeerEvents,
  calls: SystemCalls,
): Promise<VoiceCallConnected> {
  const { mediaDevices, RTCPeerConnection } = await import("react-native-webrtc");
  const opened = await openMicrophone(mediaDevices);

  if ("refused" in opened) return opened;
  const microphone = opened.stream;
  let microphoneMuted = false;
  let speakerMuted = false;
  let held = false;
  const voices: { enabled: boolean }[] = [];

  const drawSilence = () => {
    for (const track of microphone.getTracks()) track.enabled = !microphoneMuted && !held;

    for (const voice of voices) voice.enabled = !speakerMuted && !held;
  };

  const systemCall = await calls.start((next) => {
    held = next;
    drawSilence();
  });

  if (systemCall === undefined) voiceAudioModule.preferSpeaker();
  const peer = new RTCPeerConnection();

  peer.addEventListener("track", (event) => {
    const track = event.track;

    if (track === undefined || track === null) return;
    voices.push(track);
    drawSilence();
  });

  peer.addEventListener("connectionstatechange", () => {
    if (peer.connectionState !== "failed") return;
    systemCall?.finish(true);
    events.onFailed();
  });

  for (const track of microphone.getTracks()) peer.addTrack(track, microphone);
  const channel = peer.createDataChannel(VOICE_EVENTS_CHANNEL);
  channel.addEventListener("message", (message) => events.onMessage(String(message.data)));
  channel.addEventListener("open", () => events.onChannelOpen());
  channel.addEventListener("close", () => events.onChannelClosed());

  const peerOf: VoiceCallPeer = {
    offer: async () => {
      const offer = await peer.createOffer({});
      await peer.setLocalDescription(offer);

      return offer.sdp ?? "";
    },
    answer: (sdp) => peer.setRemoteDescription({ type: "answer", sdp }),
    channelOpen: () => channel.readyState === "open",
    send: (text) => channel.send(text),
    closeChannel: () => channel.close(),
    silenceMicrophone: (muted) => {
      microphoneMuted = muted;
      drawSilence();
    },
    silenceSpeaker: (muted) => {
      speakerMuted = muted;
      drawSilence();
    },
    release: () => {
      systemCall?.finish(false);
      peer.close();

      for (const track of microphone.getTracks()) track.stop();
      microphone.release();
    },
  };

  return { peer: peerOf };
}

function useStandingFacts(call: VoiceCallState | undefined) {
  const agentId = call?.agentId ?? "";
  const agent = useAgentRow(call?.agentId);
  const taskName = useTaskRow(call?.taskId ?? undefined)?.name;

  const selectRows = useMemo(
    () => selectTranscript({ kind: TRANSCRIPT_KIND.AGENT, agentId }),
    [agentId],
  );

  const messages = useQuery({ ...appStateQuery, select: selectRows, enabled: call !== undefined })
    .data?.rows?.messages;

  return {
    agentName: agent === undefined ? UNNAMED_AGENT : agentName(agent),
    provider: agent === undefined ? undefined : providerOf(agent.model),
    face: agent?.face,
    taskName,
    agent: callAgentLine(agent?.status, messages ?? []),
  };
}

export function VoiceCallProvider({ children }: { readonly children: ReactNode }) {
  const acts = useHostActs();
  const follow = useHostFollow();
  const queryClient = useQueryClient();

  const { data: callable = false } = useQuery({
    ...appStateQuery,
    select: (state) =>
      state.account.status === ACCOUNT_STATUS.SIGNED_IN && state.network.updateNeeded !== true,
  });

  const [call, setCall] = useState<VoiceCallState | undefined>(undefined);

  const [{ session, calls, presses }] = useState(() => {
    let stage: VoiceCallStage | undefined;

    const calls = systemCalls(UNNAMED_AGENT, {
      native: voiceAudioModule.startCall === undefined ? undefined : voiceAudioModule,
      newId: randomUUID,
      microphoneMuted: () => session.current()?.microphoneMuted === true,
      setMicrophoneMuted: (muted) => session.setMicrophoneMuted(muted),
      end: () => session.end(),
      onRefused: (what, cause) => console.warn(what, cause),
    });

    const session: VoiceCallSession = voiceCallSession({
      connect: (events) => connect(events, calls),
      open: async ({ agentId, sdp, starter }) => {
        const state = queryClient.getQueryData(appStateQuery.queryKey);

        const voice =
          (state === undefined ? undefined : selectAppSettingsView(state)?.voice) ??
          DEFAULT_LIVE_VOICE;

        const answer = await acts[ACT_KIND.VOICE_OPEN]({ agentId, voice, sdp });

        if (!("failure" in answer)) return answer;

        return {
          failure:
            answer.failure === AGENT_CALL_FAILURE.OPENAI_KEY_MISSING
              ? VOICE_CALL_FAILURE.OPENAI_KEY_MISSING
              : VOICE_CALL_FAILURE.NOT_STARTED,
          words: callRefusalWords(answer, starter),
        };
      },
      now: () => Date.now(),
      onChange: (next) => {
        if (next === undefined) calls.finish(stage === VOICE_CALL_STAGE.CONNECTING);
        else if (next.stage === VOICE_CALL_STAGE.LIVE && stage !== next.stage) calls.connected();
        stage = next?.stage;
        setCall(next);
      },
      onFailure: (failure, cause, words) => {
        console.warn(`The voice call stopped short: ${failure}`, cause);
        buzz(BUZZ.ERROR);
        alertFailure({ message: words ?? VOICE_CALL_NOTE[failure] });
      },
    });

    const presses = {
      setMicrophoneMuted: calls.setMicrophoneMuted,
      setSpeakerMuted: session.setSpeakerMuted,
      end: () => {
        calls.end();
        session.end();
      },
      hangUp: () => {
        calls.end();
        session.hangUp();
      },
    };

    return { session, calls, presses };
  });

  useEffect(() => {
    const subscriptions = [
      voiceAudioModule.addListener("onCallMuted", ({ callId, muted }) =>
        calls.onMuted(callId, muted),
      ),
      voiceAudioModule.addListener("onCallHeld", ({ callId, held }) => calls.onHeld(callId, held)),
      voiceAudioModule.addListener("onCallEnded", ({ callId }) => calls.onEnded(callId)),
    ];

    return () => {
      for (const subscription of subscriptions) subscription.remove();
    };
  }, [calls]);

  useEffect(() => {
    if (!callable) presses.hangUp();
  }, [callable, presses]);
  useEffect(() => () => presses.hangUp(), [presses]);

  const followedAgent = call?.agentId;
  useEffect(() => {
    if (followedAgent === undefined) return undefined;

    return follow(
      () =>
        acts[ACT_KIND.AGENTS_TRANSCRIPT]({ kind: TRANSCRIPT_KIND.AGENT, agentId: followedAgent }),
      () => undefined,
    );
  }, [acts, follow, followedAgent]);

  const facts = useStandingFacts(call);

  const standing = call === undefined ? undefined : { ...call, ...facts };
  useCallLiveActivity(standing, presses);

  useEffect(() => calls.setName(facts.agentName), [calls, facts.agentName]);

  const value: PhoneVoiceCall = {
    offered: callable,
    call: standing,
    start: (into) => {
      if (!callable) return;
      buzz(BUZZ.MEDIUM);
      calls.end();
      session.start(into);
    },
    startWhenStarted: () => {
      let land: (into: VoiceCallInto | undefined) => void = () => undefined;

      if (!callable) return land;
      buzz(BUZZ.MEDIUM);
      calls.end();
      session.startLanding(
        new Promise((resolve) => {
          land = resolve;
        }),
      );

      return land;
    },
    end: () => {
      buzz(BUZZ.LIGHT);
      presses.end();
    },
    setMicrophoneMuted: (muted) => {
      buzz(BUZZ.SELECTION);
      presses.setMicrophoneMuted(muted);
    },
    setSpeakerMuted: (muted) => {
      buzz(BUZZ.SELECTION);
      session.setSpeakerMuted(muted);
    },
  };

  return <VoiceCallContext.Provider value={value}>{children}</VoiceCallContext.Provider>;
}

function useVoiceCall(): PhoneVoiceCall {
  return useContext(VoiceCallContext);
}

export function useCallStands(): boolean {
  return useVoiceCall().call !== undefined;
}

export function useStandingCallCard(
  shown?: string | undefined,
): { readonly card: StandingCallCard; readonly open: () => void } | undefined {
  const voice = useVoiceCall();
  const router = useRouter();
  const { call } = voice;

  if (call === undefined || call.agentId === shown) return undefined;

  return {
    card: {
      agentName: call.agentName,
      harness: call.provider,
      face: call.face,
      taskName: call.taskName,
      line: callLineWords(call.stage, call.agent),
      presses: {
        microphoneMuted: call.microphoneMuted,
        speakerMuted: call.speakerMuted,
        onMicrophone: () => voice.setMicrophoneMuted(!call.microphoneMuted),
        onSpeaker: () => voice.setSpeakerMuted(!call.speakerMuted),
        onEnd: voice.end,
      },
    },
    open: () => router.push({ pathname: "/agents/[id]", params: { id: call.agentId } }),
  };
}

const SWITCH_QUESTION = {
  TITLE: "End your other call?",
  MESSAGE: "You are on a call with another agent. Talking to this one ends that call.",
  ACT: "End and talk",
} as const;

export interface AgentTalk {
  readonly call: ComposerCall | undefined;
  readonly stage: VoiceCallStage | undefined;
  readonly switching: {
    readonly title: string;
    readonly message: string;
    readonly act: string;
    readonly presented: boolean;
    readonly onAct: () => void;
    readonly onDismiss: () => void;
  };
}

export function useAgentTalk(
  agentId: string,
  taskId: string | null | undefined,
  starter: string | undefined,
): AgentTalk {
  const voice = useVoiceCall();
  const [asking, setAsking] = useState(false);
  const { call } = voice;
  const standing = useRef(call);

  useEffect(() => {
    standing.current = call;
  }, [call]);

  const start = () => {
    setAsking(false);

    if (taskId !== undefined) voice.start({ agentId, taskId, starter });
  };

  const switching = {
    title: SWITCH_QUESTION.TITLE,
    message: SWITCH_QUESTION.MESSAGE,
    act: SWITCH_QUESTION.ACT,
    presented: asking,
    onAct: start,
    onDismiss: () => setAsking(false),
  };

  const stage = call?.agentId === agentId ? call.stage : undefined;

  if (!voice.offered || taskId === undefined) return { call: undefined, stage, switching };

  if (call !== undefined && call.agentId === agentId) {
    return {
      stage,
      call: {
        kind: COMPOSER_CALL.ON_CALL,
        presses: {
          microphoneMuted: call.microphoneMuted,
          speakerMuted: call.speakerMuted,
          onMicrophone: () => voice.setMicrophoneMuted(!call.microphoneMuted),
          onSpeaker: () => voice.setSpeakerMuted(!call.speakerMuted),
          onEnd: voice.end,
        },
      },
      switching,
    };
  }

  return {
    call: {
      kind: COMPOSER_CALL.TALK,
      onTalk: () => {
        const now = standing.current;

        if (now === undefined) return start();

        if (now.agentId !== agentId) setAsking(true);
      },
    },
    stage,
    switching,
  };
}

export interface NewAgentTalk {
  readonly onTalk: () => void;
  readonly switching: AgentTalk["switching"];
}

export function useNewAgentTalk(
  start: () => Promise<VoiceCallInto | undefined>,
): NewAgentTalk | undefined {
  const voice = useVoiceCall();
  const [asking, setAsking] = useState(false);
  const standing = useRef(voice.call);

  useEffect(() => {
    standing.current = voice.call;
  }, [voice.call]);

  const go = () => {
    setAsking(false);
    void start().then(voice.startWhenStarted());
  };

  if (!voice.offered) return undefined;

  const onTalk = () => (standing.current === undefined ? go() : setAsking(true));

  return {
    onTalk,
    switching: {
      title: SWITCH_QUESTION.TITLE,
      message: SWITCH_QUESTION.MESSAGE,
      act: SWITCH_QUESTION.ACT,
      presented: asking,
      onAct: go,
      onDismiss: () => setAsking(false),
    },
  };
}
