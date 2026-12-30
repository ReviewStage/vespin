import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { TRANSCRIPT_KIND } from "@repo/features/agent-view";
import { type CallAgentLine, callAgentLine } from "@repo/features/call-agent-line";
import { iosAgentRoute } from "@repo/features/ios-app-links";
import type { ManagerFace } from "@repo/features/manager-face";
import { agentName, providerOf } from "@repo/features/model-label";
import type { ModelProvider } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SYSTEM_CALL, type SystemCalls, systemCalls } from "@repo/features/system-calls";
import { voiceCallFailureReport, voiceCallRefused } from "@repo/features/voice-call-failure";
import {
  liveEventType,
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
import { callLine } from "@repo/features/voice-call-words";
import { VOICE_CALL_STAGE, type VoiceCallStage } from "@repo/features/voice-wire";
import { DEFAULT_LIVE_VOICE } from "@repo/features/voices";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAppSettingsView, selectTranscript } from "@repo/host/app-state-reads";
import { PLANS_AND_KEYS_TITLE } from "@repo/settings/settings-views";
import { alertFailure, BUZZ, buzz, CallDock, DockGuestHost, useAnnounced } from "@repo/ui-native";
import { randomUUID } from "expo-crypto";
import { usePathname, useRouter } from "expo-router";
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
import { reportShownFailure } from "./crash-reports.js";
import { fixtureCall } from "./host/fixture-call.js";
import { useHostActs, useHostFollow } from "./host/host-provider.js";
import { appState, useAppState } from "./host/use-app-state.js";
import { useCallLiveActivity } from "./live-activity/call-activity.js";
import { lowerKeyboard } from "./native-interactions-module.js";
import { useOnTab } from "./tab-route.js";
import { useAgentRow } from "./tasks/task-windows.js";
import { voiceAudioModule } from "./voice-audio-module.js";

const VOICE_CALL_NOTE = {
  [VOICE_CALL_FAILURE.MICROPHONE_DENIED]: `The microphone is not allowed. Allow it in Settings › ${PRODUCT_NAME} › Microphone.`,
  [VOICE_CALL_FAILURE.MICROPHONE_FAILED]: "The microphone could not be opened.",
  [VOICE_CALL_FAILURE.OPENAI_KEY_MISSING]: `Add an OpenAI API key in Settings › Agents › ${PLANS_AND_KEYS_TITLE} to talk with an agent.`,
  [VOICE_CALL_FAILURE.NOT_STARTED]: "The call could not be started.",
  [VOICE_CALL_FAILURE.DROPPED]: "The call dropped.",
} as const satisfies Record<VoiceCallFailure, string>;

const MICROPHONE_DENIED_NAMES: ReadonlySet<string> = new Set(["SecurityError", "NotAllowedError"]);

const UNNAMED_AGENT = "Agent";

interface StandingVoiceCall extends VoiceCallState {
  readonly agentName: string;
  readonly provider: ModelProvider | undefined;
  readonly face: ManagerFace | undefined;
  readonly agent: CallAgentLine | undefined;
}

interface PhoneVoiceCall {
  readonly offered: boolean;
  readonly call: StandingVoiceCall | undefined;
  readonly typing: boolean;
  readonly setTyping: (typing: boolean) => void;
  readonly typeAsk: number;
  readonly askType: () => void;
  readonly start: (into: VoiceCallInto) => void;
  readonly startWhenStarted: () => (into: VoiceCallInto | undefined) => void;
  readonly end: () => void;
  readonly setMicrophoneMuted: (muted: boolean) => void;
  readonly setSpeakerMuted: (muted: boolean) => void;
}

const NO_CALL: PhoneVoiceCall = {
  offered: false,
  call: undefined,
  typing: false,
  setTyping: () => undefined,
  typeAsk: 0,
  askType: () => undefined,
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
  const systemCall = calls.begin();
  const { mediaDevices, RTCPeerConnection } = await import("react-native-webrtc");
  const opened = await openMicrophone(mediaDevices);

  if ("refused" in opened) return opened;
  const microphone = opened.stream;

  const releaseMicrophone = () => {
    for (const track of microphone.getTracks()) track.stop();
    microphone.release();
  };

  const answer = await systemCall.start();

  if (answer.system === SYSTEM_CALL.REFUSED) {
    releaseMicrophone();

    return { refused: VOICE_CALL_FAILURE.NOT_STARTED, cause: answer.cause };
  }

  if (answer.system === SYSTEM_CALL.NOT_OFFERED) voiceAudioModule.preferSpeaker();
  const peer = new RTCPeerConnection();
  let speakerMuted = false;
  const voices: { enabled: boolean }[] = [];

  peer.addEventListener("track", (event) => {
    const track = event.track;

    if (track === undefined || track === null) return;
    track.enabled = !speakerMuted;
    voices.push(track);
  });

  peer.addEventListener("connectionstatechange", () => {
    if (peer.connectionState !== "failed") return;
    systemCall.finish(true);
    events.onFailed();
  });

  for (const track of microphone.getTracks()) peer.addTrack(track, microphone);
  const channel = peer.createDataChannel(VOICE_EVENTS_CHANNEL);
  channel.addEventListener("message", (message) => {
    const type = liveEventType(String(message.data));

    if (type !== undefined) events.onEvent(type);
  });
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
    send: (event) => channel.send(JSON.stringify(event)),
    closeChannel: () => channel.close(),
    silenceMicrophone: (muted) => {
      for (const track of microphone.getTracks()) track.enabled = !muted;
    },
    silenceSpeaker: (muted) => {
      speakerMuted = muted;

      for (const voice of voices) voice.enabled = !muted;
    },
    release: () => {
      peer.close();
      releaseMicrophone();
    },
  };

  return { peer: peerOf };
}

function useStandingFacts(call: VoiceCallState | undefined) {
  const agentId = call?.agentId ?? "";
  const agent = useAgentRow(call?.agentId);

  const selectRows = useMemo(
    () => selectTranscript({ kind: TRANSCRIPT_KIND.AGENT, agentId }),
    [agentId],
  );

  const messages = useAppState(selectRows)?.rows?.messages;

  return {
    agentName: agent === undefined ? UNNAMED_AGENT : agentName(agent),
    provider: agent === undefined ? undefined : providerOf(agent.model),
    face: agent?.face,
    agent: callAgentLine(agent?.status, messages ?? []),
  };
}

const selectCallable = (state: AppStateSnapshot) =>
  state.account.status === ACCOUNT_STATUS.SIGNED_IN && state.network.updateNeeded !== true;

export function VoiceCallProvider({ children }: { readonly children: ReactNode }) {
  const acts = useHostActs();
  const follow = useHostFollow();
  const callable = useAppState(selectCallable) ?? false;

  const [call, setCall] = useState<VoiceCallState | undefined>(undefined);
  const [typing, setTyping] = useState(false);
  const [typeAsk, setTypeAsk] = useState(0);
  const [appOwned, setAppOwned] = useState(fixtureCall !== undefined);

  const [{ session, calls, presses }] = useState(() => {
    let stage: VoiceCallStage | undefined;

    const calls = systemCalls(UNNAMED_AGENT, {
      native: voiceAudioModule.startCall === undefined ? undefined : voiceAudioModule,
      newId: randomUUID,
      microphoneMuted: () => session.current()?.microphoneMuted === true,
      setMicrophoneMuted: (muted) => session.setMicrophoneMuted(muted),
      end: () => session.end(),
      onAppOwned: setAppOwned,
      onRefused: (what, cause) => console.warn(what, cause),
    });

    const session: VoiceCallSession = voiceCallSession({
      connect: (events) => connect(events, calls),
      open: async ({ agentId, sdp, starter }) => {
        const state = appState.now();

        const voice =
          (state === undefined ? undefined : selectAppSettingsView(state)?.voice) ??
          DEFAULT_LIVE_VOICE;

        const answer = await acts[ACT_KIND.VOICE_OPEN]({ agentId, voice, sdp });

        if (!("failure" in answer)) return answer;

        return voiceCallRefused(answer, starter);
      },
      ...fixtureCall,
      now: () => Date.now(),
      onChange: (next) => {
        if (next === undefined) calls.finish(stage === VOICE_CALL_STAGE.CONNECTING);
        stage = next?.stage;
        setCall(next);

        if (next === undefined) setTyping(false);
      },
      onLive: () => {
        calls.connected();
        buzz(BUZZ.SUCCESS);
      },
      onFailure: (failure, cause, words) => {
        reportShownFailure(voiceCallFailureReport(failure, cause, appState.now()));
        buzz(BUZZ.ERROR);
        alertFailure({ message: words ?? VOICE_CALL_NOTE[failure] });
      },
    });

    const presses = {
      setMicrophoneMuted: calls.setMicrophoneMuted,
      setSpeakerMuted: session.setSpeakerMuted,
      end: calls.end,
      hangUp: () => {
        calls.leave();
        session.hangUp();
      },
    };

    return { session, calls, presses };
  });

  useEffect(() => {
    const subscriptions = [
      voiceAudioModule.addListener("onCallMuted", ({ callId, muted, actionId }) =>
        calls.onMuted(callId, muted, actionId),
      ),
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
  useCallLiveActivity(appOwned ? standing : undefined, presses);

  useEffect(() => calls.setName(facts.agentName), [calls, facts.agentName]);

  const value: PhoneVoiceCall = {
    offered: callable,
    call: standing,
    typing,
    setTyping,
    typeAsk,
    askType: () => setTypeAsk((asks) => asks + 1),
    start: (into) => {
      if (!callable) return;
      buzz(BUZZ.LIGHT);
      calls.leave();
      session.start(into);
    },
    startWhenStarted: () => {
      let land: (into: VoiceCallInto | undefined) => void = () => undefined;

      if (!callable) return land;
      buzz(BUZZ.LIGHT);
      calls.leave();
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

function useOpenCall(agentId: string): () => void {
  const router = useRouter();
  const pathname = usePathname();
  const onTab = useOnTab();
  const chat = iosAgentRoute(agentId);

  return () => {
    if (pathname === chat) return;

    if (pathname.startsWith(`${chat}/`)) router.dismissTo(onTab(chat));
    else router.push(onTab(chat));
  };
}

function StandingCallDock({
  call,
  seated,
  leaving,
}: {
  readonly call: StandingVoiceCall;
  readonly seated: boolean;
  readonly leaving: boolean;
}) {
  const voice = useVoiceCall();
  const open = useOpenCall(call.agentId);
  useAnnounced(callLine(call, undefined).words, true);

  return (
    <CallDock
      seated={seated}
      leaving={leaving}
      call={{
        agentName: call.agentName,
        harness: call.provider,
        face: call.face,
        line: callLine(call, call.agent),
        startedAt: call.startedAt,
        microphoneMuted: call.microphoneMuted,
        speakerMuted: call.speakerMuted,
        onMicrophone: () => voice.setMicrophoneMuted(!call.microphoneMuted),
        onSpeaker: () => voice.setSpeakerMuted(!call.speakerMuted),
        onType: voice.askType,
        onOpen: () => {
          lowerKeyboard();
          voice.setTyping(false);
          open();
        },
        onEnd: voice.end,
      }}
    />
  );
}

export function CallDockOver({ children }: { readonly children: ReactNode }) {
  return (
    <DockGuestHost
      guest={useVoiceCall().call}
      drawGuest={(call, at) => <StandingCallDock call={call} {...at} />}
    >
      {children}
    </DockGuestHost>
  );
}

export interface CallSeat {
  readonly given: boolean;
  readonly focusAsk: number;
  readonly onFocusChange: (focused: boolean) => void;
}

export function useCallSeat(agentId: string, bare: boolean): CallSeat {
  const { call, typing, setTyping, typeAsk } = useVoiceCall();
  const here = call?.agentId === agentId;
  const [asks, setAsks] = useState({ seen: typeAsk, own: 0 });

  if (typeAsk !== asks.seen) setAsks({ seen: typeAsk, own: here ? asks.own + 1 : asks.own });

  return {
    given: here && bare && !typing,
    focusAsk: asks.own,
    onFocusChange: (focused) => {
      if (here) setTyping(focused);
    },
  };
}

const SWITCH_QUESTION = {
  TITLE: "End your other call?",
  MESSAGE: "You are on a call with another agent. Talking to this one ends that call.",
  ACT: "End and talk",
} as const;

export interface AgentTalk {
  readonly onTalk: (() => void) | undefined;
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

  if (!voice.offered || taskId === undefined || call?.agentId === agentId)
    return { onTalk: undefined, stage, switching };

  return {
    onTalk: () => {
      const now = standing.current;

      if (now === undefined) return start();

      if (now.agentId !== agentId) setAsking(true);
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
