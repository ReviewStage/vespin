import { callRefusalWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  PRODUCT_SHARE_STOPPED_BY,
  PRODUCT_SHARE_SURFACE,
  PRODUCT_SURFACE_EVENT,
  type ProductShareStoppedBy,
  type ProductShareSurface,
  productElapsedSeconds,
} from "@repo/features/analytics";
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
import {
  STANDING_SHARE_SURFACE,
  type StandingShareSurface,
  VOICE_CALL_STAGE,
} from "@repo/features/voice-wire";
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
  SCREEN_SHARE_STOPPED_BY,
  type ScreenShare,
  type ScreenShareState,
  type ScreenShareStoppedBy,
  type ShareFailed,
  type ShareSender,
  screenShare,
  shareSenderOf,
} from "./call/screen-share.js";
import { type CallShareMark, SHARE_MARK_KIND } from "./call/share-marks.js";
import {
  changedInstruction,
  SHARE_FAILURE_NOTE,
  STOPPED_INSTRUCTION,
  sharedInstruction,
  stillSharingInstruction,
} from "./call/share-words.js";
import { useSteadyDoor } from "./steady-door.js";
import { frameLevel } from "./tasks/frame-level.js";
import { MICROPHONE_USE } from "./tasks/microphone-choice.js";
import {
  MICROPHONE_REFUSAL,
  type OpenedMicrophone,
  useOpenMicrophone,
} from "./tasks/use-open-microphone.js";
import { showToast } from "./toast.js";
import {
  appStateQuery,
  selectAppSettingsView,
  selectExperiment,
  useAppStateSlice,
} from "./use-app-state.js";

export interface VoiceCallShare {
  readonly state: ScreenShareState<MediaStream>;
  readonly name: string | undefined;
  readonly blocked: boolean;
  readonly start: () => void;
  readonly change: () => void;
  readonly stop: () => void;
  readonly openSettings: (() => void) | undefined;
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
  readonly shareMarks: readonly CallShareMark[];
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

const NO_SHARE_MARKS: readonly CallShareMark[] = [];

const NO_CALL: VoiceCall = {
  call: undefined,
  start: () => undefined,
  startWhenStarted: () => () => undefined,
  end: () => undefined,
  setMicrophoneMuted: () => undefined,
  setSpeakerMuted: () => undefined,
  levels: () => () => undefined,
  share: undefined,
  shareMarks: NO_SHARE_MARKS,
};

const SELECT_SCREEN_SHARE = selectExperiment(EXPERIMENT.SCREEN_SHARE);

const IDLE_SHARE: ScreenShareState<MediaStream> = { stage: SCREEN_SHARE_STAGE.IDLE };

const SHARE_SURFACE_COUNTED_AS = {
  [STANDING_SHARE_SURFACE.WINDOW]: PRODUCT_SHARE_SURFACE.WINDOW,
  [STANDING_SHARE_SURFACE.SCREEN]: PRODUCT_SHARE_SURFACE.SCREEN,
  [STANDING_SHARE_SURFACE.TAB]: PRODUCT_SHARE_SURFACE.TAB,
} as const satisfies Record<StandingShareSurface, ProductShareSurface>;

const SHARE_STOPPED_COUNTED_AS = {
  [SCREEN_SHARE_STOPPED_BY.MEMBER]: PRODUCT_SHARE_STOPPED_BY.MEMBER,
  [SCREEN_SHARE_STOPPED_BY.OS]: PRODUCT_SHARE_STOPPED_BY.OS,
  [SCREEN_SHARE_STOPPED_BY.CALL_END]: PRODUCT_SHARE_STOPPED_BY.CALL_END,
} as const satisfies Record<ScreenShareStoppedBy, ProductShareStoppedBy>;

const H264 = "video/h264";

const VIDEO_SENDS = "sendonly";

interface VideoOffer {
  readonly offered: boolean;
  readonly onSender: (sender: RTCRtpSender) => void;
  readonly onReleased: (sender: RTCRtpSender) => void;
}

const VoiceCallContext = createContext<VoiceCall>(NO_CALL);

function toastCallFailure(words: string, cause: unknown): void {
  showToast({
    words,
    tone: STATUS_TONE.DANGER,
    failure: { surface: FAILURE_SURFACE.VOICE_CALL, cause },
    replayUnmasked: true,
  });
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

async function connectWindow(
  open: () => Promise<OpenedMicrophone>,
  context: AudioContext | undefined,
  onMeters: (meters: Meters | undefined) => void,
  events: VoiceCallPeerEvents,
  video: VideoOffer,
): Promise<VoiceCallConnected> {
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

  const screen = video.offered
    ? peer.addTransceiver("video", { direction: VIDEO_SENDS })
    : undefined;

  if (screen !== undefined) preferH264(screen);
  const channel = peer.createDataChannel(VOICE_EVENTS_CHANNEL);
  channel.onmessage = (message) => events.onMessage(String(message.data));
  channel.onopen = () => events.onChannelOpen();
  channel.onclose = () => events.onChannelClosed();
  onMeters(meters);

  if (screen !== undefined) video.onSender(screen.sender);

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
      videoAccepted: () => screen?.currentDirection === VIDEO_SENDS,
      release: () => {
        if (screen !== undefined) video.onReleased(screen.sender);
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

function countShareStarted(surface: StandingShareSurface): void {
  appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.CALL_SHARE_START, {
    share_surface: SHARE_SURFACE_COUNTED_AS[surface],
  });
}

function countShareStopped(by: ScreenShareStoppedBy, milliseconds: number): void {
  appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.CALL_SHARE_STOP, {
    share_stopped_by: SHARE_STOPPED_COUNTED_AS[by],
    elapsed_seconds: productElapsedSeconds(milliseconds),
  });
}

interface ShareTold {
  stated: boolean;
  name: string | undefined;
}

interface VideoSender {
  readonly rtp: RTCRtpSender;
  readonly share: ShareSender<MediaStreamTrack>;
}

function sharedName(): string | undefined {
  return appPlatform().sharedWindowName?.();
}

function retold(share: ScreenShare<MediaStream>, name: string | undefined): string | undefined {
  const now = share.state();

  if (now.stage === SCREEN_SHARE_STAGE.STARTING) return undefined;

  return now.stage === SCREEN_SHARE_STAGE.SHARING
    ? stillSharingInstruction(now.surface, name)
    : STOPPED_INSTRUCTION;
}

export function VoiceCallProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const queryClient = useQueryClient();
  const openMicrophone = useOpenMicrophone(MICROPHONE_USE.CALL);
  const screenOn = useAppStateSlice(SELECT_SCREEN_SHARE);
  const [call, setCall] = useState<VoiceCallState | undefined>(undefined);
  const meters = useRef<Meters | undefined>(undefined);
  const [levels] = useState(() => levelsOf(meters));
  const opener = useRef(openMicrophone);
  const pressed = useRef<AudioContext | undefined>(undefined);
  const offersVideo = useRef(screenOn);
  const videoSender = useRef<VideoSender | undefined>(undefined);
  const sharedWith = useRef<string | undefined>(undefined);
  const resumed = useRef<() => void>(() => undefined);
  const [shareState, setShareState] = useState<ScreenShareState<MediaStream>>(IDLE_SHARE);
  const [shareName, setShareName] = useState<string | undefined>(undefined);
  const [blockedOn, setBlockedOn] = useState<string | undefined>(undefined);
  const [shareMarks, setShareMarks] = useState<readonly CallShareMark[]>(NO_SHARE_MARKS);
  const told = useRef<ShareTold>({ stated: false, name: undefined });

  useEffect(() => {
    opener.current = openMicrophone;
  }, [openMicrophone]);

  useEffect(() => {
    offersVideo.current = screenOn;
  }, [screenOn]);

  const [session] = useState<VoiceCallSession>(() =>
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
          {
            offered: offersVideo.current === true && canShareWindow(),
            onSender: (sender) => {
              videoSender.current = { rtp: sender, share: shareSenderOf(sender) };
            },
            onReleased: (sender) => {
              if (videoSender.current?.rtp === sender) videoSender.current = undefined;
            },
          },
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
      onResumed: () => resumed.current(),
    }),
  );

  const [share] = useState<ScreenShare<MediaStream>>(() => {
    const tell = (content: string) => {
      told.current.stated = true;
      session.instruct({ eventId: crypto.randomUUID(), content });
    };

    const mark = (agentId: string | undefined, made: (agentId: string) => CallShareMark) => {
      if (agentId !== undefined) setShareMarks((marks) => [...marks, made(agentId)]);
    };

    return screenShare<MediaStreamTrack, MediaStream>({
      capture: captureWindow,
      sender: () => videoSender.current?.share,
      now: () => Date.now(),
      onChange: setShareState,
      onShared: (surface, changed) => {
        const name = sharedName();
        told.current.name = name;
        setShareName(name);
        tell(changed ? changedInstruction(surface, name) : sharedInstruction(surface, name));

        if (changed) return;
        sharedWith.current = session.current()?.agentId;
        countShareStarted(surface);
        mark(sharedWith.current, (agentId) => ({
          kind: SHARE_MARK_KIND.SHARED,
          agentId,
          at: Date.now(),
          surface,
        }));
      },
      onStopped: (by, milliseconds) => {
        const agentId = sharedWith.current;
        sharedWith.current = undefined;
        told.current.name = undefined;
        setShareName(undefined);
        tell(STOPPED_INSTRUCTION);
        countShareStopped(by, milliseconds);
        mark(agentId, (shared) => ({
          kind: SHARE_MARK_KIND.STOPPED,
          agentId: shared,
          at: Date.now(),
          lengthMs: milliseconds,
        }));
      },
      onFailed: (failed: ShareFailed) => {
        if (failed.failure === SCREEN_SHARE_FAILURE.DENIED) return;

        if (
          failed.failure === SCREEN_SHARE_FAILURE.OS_BLOCKED &&
          appPlatform().openScreenRecordingSettings !== undefined
        ) {
          return setBlockedOn(session.current()?.callId);
        }

        toastCallFailure(SHARE_FAILURE_NOTE[failed.failure], failed.name);
      },
    });
  });

  useEffect(() => {
    resumed.current = () => {
      if (!told.current.stated) return;
      const content = retold(share, told.current.name);

      if (content !== undefined) session.instruct({ eventId: crypto.randomUUID(), content });
    };
  }, [share, session]);

  const shareable = call?.stage === VOICE_CALL_STAGE.LIVE && call.video;
  const shareOffered = shareable && screenOn === true && canShareWindow();

  useEffect(() => {
    if (shareOffered) return;
    share.stop(shareable ? SCREEN_SHARE_STOPPED_BY.MEMBER : SCREEN_SHARE_STOPPED_BY.CALL_END);
  }, [shareOffered, shareable, share]);

  const sharing = shareState.stage !== SCREEN_SHARE_STAGE.IDLE;

  useEffect(() => {
    if (!sharing) return;
    appPlatform().markSharing?.(true);

    return () => appPlatform().markSharing?.(false);
  }, [sharing]);

  const start = (into: VoiceCallInto) => {
    pressed.current = pressedContext();
    told.current = { stated: false, name: undefined };
    session.start(into);
  };

  const startWhenStarted = (): CallWhenStarted => {
    pressed.current = pressedContext();
    told.current = { stated: false, name: undefined };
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

  const blocked = blockedOn !== undefined && blockedOn === call?.callId;

  const shareDoor = useMemo<VoiceCallShare | undefined>(
    () =>
      shareOffered
        ? {
            state: shareState,
            name: shareName,
            blocked,
            start: () => {
              setBlockedOn(undefined);
              share.start();
            },
            change: share.change,
            stop: () => share.stop(SCREEN_SHARE_STOPPED_BY.MEMBER),
            openSettings:
              appPlatform().openScreenRecordingSettings === undefined
                ? undefined
                : () => appPlatform().openScreenRecordingSettings?.(),
          }
        : undefined,
    [shareOffered, shareState, shareName, blocked, share],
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
      shareMarks,
    }),
    [call, steadyStart, steadyStartWhenStarted, session, levels, shareDoor, shareMarks],
  );

  return <VoiceCallContext value={value}>{children}</VoiceCallContext>;
}

export function useVoiceCall(): VoiceCall {
  return useContext(VoiceCallContext);
}
