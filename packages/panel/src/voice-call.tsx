import { callRefusalWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  VOICE_CALL_FAILURE,
  VOICE_EVENTS_CHANNEL,
  type VoiceCallConnected,
  type VoiceCallFailure,
  type VoiceCallInto,
  type VoiceCallPeerEvents,
  type VoiceCallSession,
  type VoiceCallState,
  voiceCallSession,
} from "@repo/features/voice-call-session";
import { VOICE_CALL_STAGE } from "@repo/features/voice-wire";
import { DEFAULT_LIVE_VOICE } from "@repo/features/voices";
import { ACT_KIND } from "@repo/host/acts";
import { EXPERIMENT } from "@repo/settings";
import { type CallLevel, type CallLevels, STATUS_TONE } from "@repo/ui";
import { OPENAI_KEY_MISSING_NOTE } from "@repo/ui/microphone-access";
import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { sendAct } from "./act.js";
import { appPlatform } from "./app-platform.js";
import {
  canShareWindow,
  captureWindow,
  SCREEN_SHARE_FAILURE,
  SCREEN_SHARE_STAGE,
  type ScreenShare,
  type ScreenShareState,
  screenShare,
} from "./call/screen-share.js";
import {
  OPEN_SETTINGS,
  SHARE_FAILURE_NOTE,
  SHARED_INSTRUCTION,
  STOPPED_INSTRUCTION,
} from "./call/share-words.js";
import { useSteadyDoor } from "./steady-door.js";
import { frameLevel } from "./tasks/frame-level.js";
import {
  MICROPHONE_REFUSAL,
  type OpenedMicrophone,
  useOpenMicrophone,
} from "./tasks/use-open-microphone.js";
import { showToast, type ToastAction } from "./toast.js";
import {
  appStateQuery,
  selectAppSettingsView,
  selectExperiment,
  useAppStateSlice,
} from "./use-app-state.js";

export interface VoiceCallShare {
  readonly state: ScreenShareState<MediaStream>;
  readonly name: string | undefined;
  readonly start: () => void;
  readonly stop: () => void;
}

export interface VoiceCall {
  readonly call: VoiceCallState | undefined;
  readonly start: (into: VoiceCallInto) => void;
  readonly startWhenStarted: () => CallWhenStarted;
  readonly end: () => void;
  readonly setMicrophoneMuted: (muted: boolean) => void;
  readonly setSpeakerMuted: (muted: boolean) => void;
  readonly levels: CallLevels;
  readonly share: VoiceCallShare | undefined;
}

export type CallWhenStarted = (into: VoiceCallInto | undefined) => void;

const VOICE_CALL_NOTE: Record<VoiceCallFailure, string> = {
  [VOICE_CALL_FAILURE.MICROPHONE_DENIED]:
    "The microphone is not allowed. Allow it in System Settings › Privacy & Security › Microphone.",
  [VOICE_CALL_FAILURE.MICROPHONE_FAILED]: "Couldn't open the microphone.",
  [VOICE_CALL_FAILURE.OPENAI_KEY_MISSING]: OPENAI_KEY_MISSING_NOTE,
  [VOICE_CALL_FAILURE.NOT_STARTED]: "Couldn't start the call.",
  [VOICE_CALL_FAILURE.DROPPED]: "The call dropped.",
};

const ANALYZER_FFT_SIZE = 1_024;

const LEVEL_FALL = 0.86;

const SILENCE: CallLevel = { you: 0, voice: 0 };

interface Meters {
  readonly context: AudioContext;
  readonly you: AnalyserNode;
  voice: AnalyserNode | undefined;
}

const NO_CALL: VoiceCall = {
  call: undefined,
  start: () => undefined,
  startWhenStarted: () => () => undefined,
  end: () => undefined,
  setMicrophoneMuted: () => undefined,
  setSpeakerMuted: () => undefined,
  levels: () => () => undefined,
  share: undefined,
};

const SELECT_SCREEN_SHARE = selectExperiment(EXPERIMENT.SCREEN_SHARE);

const IDLE_SHARE: ScreenShareState<MediaStream> = { stage: SCREEN_SHARE_STAGE.IDLE };

const H264 = "video/h264";

const VIDEO_SENDS = "sendonly";

const SHARE_ENCODING = { maxBitrate: 600_000 } as const;

const openCallMicrophone = () => navigator.mediaDevices.getUserMedia({ audio: true });

const VoiceCallContext = createContext<VoiceCall>(NO_CALL);

function toastCallFailure(words: string, cause: unknown, action?: ToastAction): void {
  showToast({
    words,
    tone: STATUS_TONE.DANGER,
    failure: { surface: FAILURE_SURFACE.VOICE_CALL, cause },
    replayUnmasked: true,
    ...(action === undefined ? undefined : { action }),
  });
}

function preferH264(transceiver: RTCRtpTransceiver): void {
  const codecs = RTCRtpReceiver.getCapabilities("video")?.codecs ?? [];
  const h264 = codecs.filter((codec) => codec.mimeType.toLowerCase() === H264);

  if (h264.length === 0) return;

  try {
    transceiver.setCodecPreferences([
      ...h264,
      ...codecs.filter((codec) => codec.mimeType.toLowerCase() !== H264),
    ]);
  } catch {
    return;
  }
}

function pressedContext(): AudioContext | undefined {
  try {
    const context = new AudioContext();
    context.resume().catch(() => undefined);

    return context;
  } catch {
    return undefined;
  }
}

function analyzerOf(context: AudioContext, stream: MediaStream): AnalyserNode {
  const analyzer = context.createAnalyser();
  analyzer.fftSize = ANALYZER_FFT_SIZE;
  context.createMediaStreamSource(stream).connect(analyzer);

  return analyzer;
}

async function connectWindow(
  open: () => Promise<OpenedMicrophone>,
  context: AudioContext | undefined,
  onMeters: (meters: Meters | undefined) => void,
  events: VoiceCallPeerEvents,
): Promise<VoiceCallConnected<RTCRtpSender>> {
  const opened = await open();

  if ("refused" in opened) {
    context?.close().catch(() => undefined);

    return {
      refused:
        opened.refused === MICROPHONE_REFUSAL.DENIED
          ? VOICE_CALL_FAILURE.MICROPHONE_DENIED
          : VOICE_CALL_FAILURE.MICROPHONE_FAILED,
    };
  }

  const microphone = opened.stream;
  const peer = new RTCPeerConnection();
  const speaker = new Audio();
  speaker.autoplay = true;

  const meters: Meters | undefined =
    context === undefined
      ? undefined
      : { context, you: analyzerOf(context, microphone), voice: undefined };

  peer.ontrack = (event) => {
    const voice = event.streams[0] ?? new MediaStream([event.track]);
    speaker.srcObject = voice;

    if (meters !== undefined) meters.voice = analyzerOf(meters.context, voice);
  };

  peer.onconnectionstatechange = () => {
    if (peer.connectionState === "failed") events.onFailed();
  };

  for (const track of microphone.getTracks()) peer.addTrack(track, microphone);

  const screen = peer.addTransceiver("video", {
    direction: VIDEO_SENDS,
    sendEncodings: [SHARE_ENCODING],
  });

  preferH264(screen);
  const channel = peer.createDataChannel(VOICE_EVENTS_CHANNEL);
  channel.onmessage = (message) => events.onMessage(String(message.data));
  channel.onopen = () => events.onChannelOpen();
  channel.onclose = () => events.onChannelClosed();
  onMeters(meters);

  return {
    peer: {
      offer: async () => {
        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);

        return offer.sdp ?? "";
      },
      answer: (sdp) => peer.setRemoteDescription({ type: "answer", sdp }),
      channelOpen: () => channel.readyState === "open",
      send: (text) => channel.send(text),
      closeChannel: () => channel.close(),
      silenceMicrophone: (muted) => {
        for (const track of microphone.getTracks()) track.enabled = !muted;
      },
      silenceSpeaker: (muted) => {
        speaker.muted = muted;
      },
      screen: screen.sender,
      release: () => {
        peer.close();

        for (const track of microphone.getTracks()) track.stop();
        speaker.srcObject = null;
        meters?.context.close().catch(() => undefined);
        onMeters(undefined);
      },
    },
  };
}

function heard(analyzer: AnalyserNode | undefined, samples: Uint8Array<ArrayBuffer>): number {
  if (analyzer === undefined) return 0;
  analyzer.getByteTimeDomainData(samples);

  return frameLevel(samples);
}

function levelsOf(standing: { readonly current: Meters | undefined }): CallLevels {
  const draws = new Set<(level: CallLevel) => void>();
  const samples = new Uint8Array(ANALYZER_FFT_SIZE);
  let level = SILENCE;
  let frame = 0;

  const read = () => {
    const meters = standing.current;
    level = {
      you: Math.max(heard(meters?.you, samples), level.you * LEVEL_FALL),
      voice: Math.max(heard(meters?.voice, samples), level.voice * LEVEL_FALL),
    };

    for (const draw of draws) draw(level);
    frame = requestAnimationFrame(read);
  };

  return (draw) => {
    draws.add(draw);

    if (draws.size === 1) frame = requestAnimationFrame(read);

    return () => {
      draws.delete(draw);

      if (draws.size > 0) return;
      cancelAnimationFrame(frame);
      level = SILENCE;
    };
  };
}

function sharedName(): string | undefined {
  return appPlatform().sharedWindowName?.();
}

export function VoiceCallProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const queryClient = useQueryClient();
  const openMicrophone = useOpenMicrophone(openCallMicrophone);
  const screenOn = useAppStateSlice(SELECT_SCREEN_SHARE);
  const [call, setCall] = useState<VoiceCallState | undefined>(undefined);
  const meters = useRef<Meters | undefined>(undefined);
  const [levels] = useState(() => levelsOf(meters));
  const opener = useRef(openMicrophone);
  const pressed = useRef<AudioContext | undefined>(undefined);
  const [shareState, setShareState] = useState<ScreenShareState<MediaStream>>(IDLE_SHARE);
  const [shareName, setShareName] = useState<string | undefined>(undefined);

  useEffect(() => {
    opener.current = openMicrophone;
  }, [openMicrophone]);

  const [session] = useState<VoiceCallSession<RTCRtpSender>>(() =>
    voiceCallSession({
      connect: (events) => {
        const context = pressed.current;
        pressed.current = undefined;

        return connectWindow(
          opener.current,
          context,
          (made) => {
            if (made !== undefined || meters.current?.context === context) meters.current = made;
          },
          events,
        );
      },
      open: async ({ agentId, sdp, starter }) => {
        const state = queryClient.getQueryData(appStateQuery.queryKey);

        const voice =
          (state === undefined ? undefined : selectAppSettingsView(state)?.voice) ??
          DEFAULT_LIVE_VOICE;

        const answer = await sendAct(ACT_KIND.VOICE_OPEN, { agentId, voice, sdp });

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
      onChange: setCall,
      onFailure: (failure, cause, words) =>
        toastCallFailure(words ?? VOICE_CALL_NOTE[failure], cause),
    }),
  );

  const [share] = useState<ScreenShare<MediaStream>>(() => {
    const tell = (content: string) => session.instruct({ eventId: crypto.randomUUID(), content });

    return screenShare<MediaStreamTrack, MediaStream>({
      capture: captureWindow,
      sender: () => session.screen(),
      onChange: setShareState,
      onShared: () => {
        setShareName(sharedName());
        tell(SHARED_INSTRUCTION);
        appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.CALL_SHARE_START, {});
      },
      onStopped: () => {
        setShareName(undefined);
        tell(STOPPED_INSTRUCTION);
      },
      onFailed: ({ failure, name }) => {
        if (failure === SCREEN_SHARE_FAILURE.CANCELED) return;

        const settings =
          failure === SCREEN_SHARE_FAILURE.OS_BLOCKED &&
          appPlatform().openScreenRecordingSettings !== undefined
            ? { label: OPEN_SETTINGS, onPress: () => appPlatform().openScreenRecordingSettings?.() }
            : undefined;

        toastCallFailure(SHARE_FAILURE_NOTE[failure], name, settings);
      },
    });
  });

  const shareOffered =
    call?.stage === VOICE_CALL_STAGE.LIVE && screenOn === true && canShareWindow();

  useEffect(() => {
    if (!shareOffered) share.stop();
  }, [shareOffered, share]);

  const start = (into: VoiceCallInto) => {
    pressed.current = pressedContext();
    session.start(into);
  };

  const startWhenStarted = (): CallWhenStarted => {
    pressed.current = pressedContext();
    let land: CallWhenStarted = () => undefined;
    session.startLanding(
      new Promise((resolve) => {
        land = resolve;
      }),
    );

    return land;
  };

  useEffect(() => {
    const hangUp = () => session.hangUp();
    window.addEventListener("pagehide", hangUp);

    return () => {
      window.removeEventListener("pagehide", hangUp);
      hangUp();
    };
  }, [session]);

  const steadyStart = useSteadyDoor(start);
  const steadyStartWhenStarted = useSteadyDoor(startWhenStarted);

  const shareDoor = useMemo<VoiceCallShare | undefined>(
    () =>
      shareOffered
        ? { state: shareState, name: shareName, start: share.start, stop: share.stop }
        : undefined,
    [shareOffered, shareState, shareName, share],
  );

  const value = useMemo<VoiceCall>(
    () => ({
      call,
      start: steadyStart,
      startWhenStarted: steadyStartWhenStarted,
      end: session.end,
      setMicrophoneMuted: session.setMicrophoneMuted,
      setSpeakerMuted: session.setSpeakerMuted,
      levels,
      share: shareDoor,
    }),
    [call, steadyStart, steadyStartWhenStarted, session, levels, shareDoor],
  );

  return <VoiceCallContext value={value}>{children}</VoiceCallContext>;
}

export function useVoiceCall(): VoiceCall {
  return useContext(VoiceCallContext);
}
