import { callRefusalWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  VOICE_CALL_FAILURE,
  VOICE_CALL_REACHED,
  VOICE_EVENTS_CHANNEL,
  type VoiceCallConnected,
  type VoiceCallEnded,
  type VoiceCallFailure,
  type VoiceCallInto,
  type VoiceCallPeerEvents,
  type VoiceCallSession,
  type VoiceCallState,
  voiceCallSession,
} from "@repo/features/voice-call-session";
import { DEFAULT_LIVE_VOICE } from "@repo/features/voices";
import { ACT_KIND } from "@repo/host/acts";
import { type CallLevel, type CallLevels, STATUS_TONE } from "@repo/ui";
import { OPENAI_KEY_MISSING_NOTE } from "@repo/ui/microphone-access";
import { useQueryClient } from "@tanstack/react-query";
import { Option, Schema } from "effect";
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
import {
  PANEL_SPAN,
  type PanelSpanAttributes,
  recordPanelSpan,
  VOICE_CALL_SPAN_ATTRIBUTE,
  type VoiceCallSpanAttribute,
} from "./panel-spans.js";
import { useSteadyDoor } from "./steady-door.js";
import { frameLevel } from "./tasks/frame-level.js";
import {
  MICROPHONE_REFUSAL,
  type OpenedMicrophone,
  useOpenMicrophone,
} from "./tasks/use-open-microphone.js";
import { showToast } from "./toast.js";
import { appStateQuery, selectAppSettingsView } from "./use-app-state.js";

export interface VoiceCall {
  readonly call: VoiceCallState | undefined;
  readonly start: (into: VoiceCallInto) => void;
  readonly startWhenStarted: () => CallWhenStarted;
  readonly end: () => void;
  readonly setMicrophoneMuted: (muted: boolean) => void;
  readonly setSpeakerMuted: (muted: boolean) => void;
  readonly levels: CallLevels;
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

const HEARD_SAMPLE_MS = 250;

const SENT_SAMPLE_MS = 1_000;

const NO_TRACK = "none";

const DEFAULT_DEVICE_ID = "default";

const NO_DIRECTION = "none";

const METER_RUNNING: AudioContextState = "running";

const SENT_STATS = {
  OUTBOUND: "outbound-rtp",
  SOURCE: "media-source",
} as const satisfies Record<string, RTCStatsType>;

interface SentCount {
  bytes: number;
  packets: number;
  sound: boolean;
}

const sentStatsSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal(SENT_STATS.OUTBOUND),
    bytesSent: Schema.Number,
    packetsSent: Schema.Number,
  }),
  Schema.Struct({ type: Schema.Literal(SENT_STATS.SOURCE), totalAudioEnergy: Schema.Number }),
]);

const readSentStats = Schema.decodeUnknownOption(sentStatsSchema);

function countSent(sent: SentCount, read: Option.Option<typeof sentStatsSchema.Type>): void {
  if (Option.isNone(read)) return;

  if (read.value.type === SENT_STATS.OUTBOUND) {
    sent.bytes = read.value.bytesSent;
    sent.packets = read.value.packetsSent;

    return;
  }

  if (read.value.totalAudioEnergy > 0) sent.sound = true;
}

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
};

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

async function connectWindow(
  open: () => Promise<OpenedMicrophone>,
  context: AudioContext | undefined,
  onMeters: (meters: Meters | undefined) => void,
  events: VoiceCallPeerEvents,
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

  const [sender] = microphone.getTracks().map((track) => peer.addTrack(track, microphone));
  const [metered] = microphone.getAudioTracks();
  const peaks = { you: 0, voice: 0 };
  const sent: SentCount = { bytes: 0, packets: 0, sound: false };

  const counting = setInterval(() => {
    sender
      ?.getStats()
      .then((stats) => {
        for (const report of stats.values()) countSent(sent, readSentStats(report));
      })
      .catch(() => undefined);
  }, SENT_SAMPLE_MS);

  const samples = new Uint8Array(ANALYZER_FFT_SIZE);

  const sampling =
    meters === undefined
      ? undefined
      : setInterval(() => {
          peaks.you = Math.max(peaks.you, heard(meters.you, samples));
          peaks.voice = Math.max(peaks.voice, heard(meters.voice, samples));
        }, HEARD_SAMPLE_MS);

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
      heard: () =>
        meters === undefined
          ? undefined
          : {
              microphone: peaks.you > 0,
              voice: peaks.voice > 0,
              metering: meters.context.state === METER_RUNNING,
            },
      sent: () => {
        const track = sender?.track ?? undefined;
        const transceiver = peer.getTransceivers().find((each) => each.sender === sender);
        const settings = track?.getSettings() ?? {};

        return {
          ...sent,
          track: track?.readyState ?? NO_TRACK,
          enabled: track?.enabled === true,
          muted: track?.muted === true,
          metered: track !== undefined && track === metered,
          direction: transceiver?.currentDirection ?? NO_DIRECTION,
          echoCancellation: settings.echoCancellation === true,
          autoGainControl: settings.autoGainControl === true,
          noiseSuppression: settings.noiseSuppression === true,
          sampleRate: settings.sampleRate,
          channelCount: settings.channelCount,
          defaultDevice: settings.deviceId === DEFAULT_DEVICE_ID,
        };
      },
      release: () => {
        clearInterval(sampling);
        clearInterval(counting);
        peer.close();

        for (const track of microphone.getTracks()) track.stop();
        speaker.srcObject = null;
        meters?.context.close().catch(() => undefined);
        onMeters(undefined);
      },
    },
  };
}

function callEndedAttributes(ended: VoiceCallEnded): PanelSpanAttributes {
  const attributes: Partial<Record<VoiceCallSpanAttribute, string | boolean | number>> = {
    [VOICE_CALL_SPAN_ATTRIBUTE.AGENT]: ended.agentId,
    [VOICE_CALL_SPAN_ATTRIBUTE.REACHED]: ended.reached,
    [VOICE_CALL_SPAN_ATTRIBUTE.END]: ended.end,
  };

  if (ended.callId !== undefined) attributes[VOICE_CALL_SPAN_ATTRIBUTE.CALL] = ended.callId;

  if (ended.failure !== undefined) attributes[VOICE_CALL_SPAN_ATTRIBUTE.FAILURE] = ended.failure;

  if (ended.heard !== undefined) {
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.MICROPHONE_HEARD] = ended.heard.microphone;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.VOICE_HEARD] = ended.heard.voice;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.SILENT] =
      ended.reached === VOICE_CALL_REACHED.LIVE && !ended.heard.microphone && !ended.heard.voice;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.METERING] = ended.heard.metering;
  }

  if (ended.sent !== undefined) {
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.SENT_BYTES] = ended.sent.bytes;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.SENT_PACKETS] = ended.sent.packets;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.SENT_SOUND] = ended.sent.sound;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.SENDER_TRACK] = ended.sent.track;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.SENDER_ENABLED] = ended.sent.enabled;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.SENDER_MUTED] = ended.sent.muted;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.SENDER_METERED] = ended.sent.metered;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.AUDIO_DIRECTION] = ended.sent.direction;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.ECHO_CANCELLATION] = ended.sent.echoCancellation;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.AUTO_GAIN_CONTROL] = ended.sent.autoGainControl;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.NOISE_SUPPRESSION] = ended.sent.noiseSuppression;
    attributes[VOICE_CALL_SPAN_ATTRIBUTE.DEFAULT_DEVICE] = ended.sent.defaultDevice;

    if (ended.sent.sampleRate !== undefined) {
      attributes[VOICE_CALL_SPAN_ATTRIBUTE.SAMPLE_RATE] = ended.sent.sampleRate;
    }

    if (ended.sent.channelCount !== undefined) {
      attributes[VOICE_CALL_SPAN_ATTRIBUTE.CHANNEL_COUNT] = ended.sent.channelCount;
    }
  }

  return attributes;
}

function recordCallEnded(ended: VoiceCallEnded, startedAt: number): void {
  recordPanelSpan({
    name: PANEL_SPAN.VOICE_CALL_ENDED,
    startedAt,
    endedAt: Date.now(),
    attributes: () => callEndedAttributes(ended),
  });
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

export function VoiceCallProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const queryClient = useQueryClient();
  const openMicrophone = useOpenMicrophone();
  const [call, setCall] = useState<VoiceCallState | undefined>(undefined);
  const meters = useRef<Meters | undefined>(undefined);
  const [levels] = useState(() => levelsOf(meters));
  const opener = useRef(openMicrophone);
  const pressed = useRef<AudioContext | undefined>(undefined);
  const pressedAt = useRef(0);

  useEffect(() => {
    opener.current = openMicrophone;
  }, [openMicrophone]);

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
        );
      },
      open: async ({ agentId, sdp }) => {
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
          words: callRefusalWords(answer),
        };
      },
      now: () => Date.now(),
      onChange: setCall,
      onFailure: (failure, cause, words) =>
        toastCallFailure(words ?? VOICE_CALL_NOTE[failure], cause),
      onEnded: (ended) => recordCallEnded(ended, pressedAt.current),
    }),
  );

  const start = (into: VoiceCallInto) => {
    pressed.current = pressedContext();
    pressedAt.current = Date.now();
    session.start(into);
  };

  const startWhenStarted = (): CallWhenStarted => {
    pressed.current = pressedContext();
    pressedAt.current = Date.now();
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

  const value = useMemo<VoiceCall>(
    () => ({
      call,
      start: steadyStart,
      startWhenStarted: steadyStartWhenStarted,
      end: session.end,
      setMicrophoneMuted: session.setMicrophoneMuted,
      setSpeakerMuted: session.setSpeakerMuted,
      levels,
    }),
    [call, steadyStart, steadyStartWhenStarted, session, levels],
  );

  return <VoiceCallContext value={value}>{children}</VoiceCallContext>;
}

export function useVoiceCall(): VoiceCall {
  return useContext(VoiceCallContext);
}
