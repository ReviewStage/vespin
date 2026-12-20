import { EXCESS_KEYS, unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Schema as EffectSchema, Result } from "effect";
import { VOICE_CALL_STAGE, type VoiceCallStage } from "./voice-wire.js";

export const VOICE_EVENTS_CHANNEL = "oai-events";

const LIVE_EVENT = {
  MUTE: "session.input_audio.mute",
  UNMUTE: "session.input_audio.unmute",
  CLOSE: "session.close",
  STARTED: "session.started",
  CLOSED: "session.closed",
} as const;

type LiveClientEvent = (typeof LIVE_EVENT)["MUTE" | "UNMUTE" | "CLOSE"];

export const VOICE_CALL_CONNECT = {
  STARTED_WITHIN_MS: 20_000,
} as const;

export const VOICE_CALL_FAILURE = {
  MICROPHONE_DENIED: "microphone-denied",
  MICROPHONE_FAILED: "microphone-failed",
  OPENAI_KEY_MISSING: "openai-key-missing",
  NOT_STARTED: "not-started",
  DROPPED: "dropped",
} as const;

export type VoiceCallFailure = (typeof VOICE_CALL_FAILURE)[keyof typeof VOICE_CALL_FAILURE];

export const VOICE_CALL_REACHED = {
  CONNECTING: "connecting",
  ANSWERED: "answered",
  CHANNEL_OPEN: "channel_open",
  LIVE: "live",
} as const;

type VoiceCallReached = (typeof VOICE_CALL_REACHED)[keyof typeof VOICE_CALL_REACHED];

export const VOICE_CALL_END = {
  MEMBER: "member",
  HANG_UP: "hang_up",
  REPLACED: "replaced",
  NOT_LANDED: "not_landed",
  CLOSED: "closed",
  CHANNEL_CLOSED: "channel_closed",
  FAILED: "failed",
} as const;

type VoiceCallEnd = (typeof VOICE_CALL_END)[keyof typeof VOICE_CALL_END];

interface VoiceCallHeard {
  readonly microphone: boolean;
  readonly voice: boolean;
  readonly metering: boolean;
}

interface VoiceCallSent {
  readonly bytes: number;
  readonly packets: number;
  readonly sound: boolean;
  readonly track: string;
  readonly enabled: boolean;
  readonly muted: boolean;
  readonly metered: boolean;
  readonly direction: string;
  readonly echoCancellation: boolean;
  readonly autoGainControl: boolean;
  readonly noiseSuppression: boolean;
  readonly sampleRate: number | undefined;
  readonly channelCount: number | undefined;
  readonly defaultDevice: boolean;
}

export interface VoiceCallEnded {
  readonly agentId: string;
  readonly callId: string | undefined;
  readonly reached: VoiceCallReached;
  readonly end: VoiceCallEnd;
  readonly failure: VoiceCallFailure | undefined;
  readonly heard: VoiceCallHeard | undefined;
  readonly sent: VoiceCallSent | undefined;
}

export interface VoiceCallState {
  readonly stage: VoiceCallStage;
  readonly agentId: string;
  readonly taskId: string | null;
  readonly callId: string | undefined;
  readonly startedAt: number | undefined;
  readonly microphoneMuted: boolean;
  readonly speakerMuted: boolean;
}

export interface VoiceCallInto {
  readonly agentId: string;
  readonly taskId: string | null;
}

export interface VoiceCallPeerEvents {
  readonly onMessage: (text: string) => void;
  readonly onChannelOpen: () => void;
  readonly onChannelClosed: () => void;
  readonly onFailed: () => void;
}

export interface VoiceCallPeer {
  readonly offer: () => Promise<string>;
  readonly answer: (sdp: string) => Promise<void>;
  readonly channelOpen: () => boolean;
  readonly send: (text: string) => void;
  readonly closeChannel: () => void;
  readonly silenceMicrophone: (muted: boolean) => void;
  readonly silenceSpeaker: (muted: boolean) => void;
  readonly heard?: () => VoiceCallHeard | undefined;
  readonly sent?: () => VoiceCallSent | undefined;
  readonly release: () => void;
}

export type VoiceCallConnected =
  | { readonly peer: VoiceCallPeer }
  | {
      readonly refused:
        | typeof VOICE_CALL_FAILURE.MICROPHONE_DENIED
        | typeof VOICE_CALL_FAILURE.MICROPHONE_FAILED;
    };

type VoiceCallOpened =
  | { readonly callId: string; readonly sdp: string }
  | {
      readonly failure:
        | typeof VOICE_CALL_FAILURE.OPENAI_KEY_MISSING
        | typeof VOICE_CALL_FAILURE.NOT_STARTED;
      readonly words?: string | undefined;
    };

export interface VoiceCallSessionSeams {
  readonly connect: (events: VoiceCallPeerEvents) => Promise<VoiceCallConnected>;
  readonly open: (offer: {
    readonly agentId: string;
    readonly sdp: string;
  }) => Promise<VoiceCallOpened>;
  readonly now: () => number;
  readonly onChange: (call: VoiceCallState | undefined) => void;
  readonly onFailure: (failure: VoiceCallFailure, cause: unknown, words?: string) => void;
  readonly onEnded?: (ended: VoiceCallEnded) => void;
}

export interface VoiceCallSession {
  readonly current: () => VoiceCallState | undefined;
  readonly start: (into: VoiceCallInto) => void;
  readonly startLanding: (landing: Promise<VoiceCallInto | undefined>) => void;
  readonly end: () => void;
  readonly hangUp: () => void;
  readonly setMicrophoneMuted: (muted: boolean) => void;
  readonly setSpeakerMuted: (muted: boolean) => void;
}

const readServerEvent = readEither(EffectSchema.Struct({ type: EffectSchema.String }), {
  excess: EXCESS_KEYS.DROP,
});

function liveEventType(text: string): string | undefined {
  try {
    return Result.getOrUndefined(readServerEvent(unparsedWire(JSON.parse(text))))?.type;
  } catch {
    return undefined;
  }
}

function liveClientEvent(type: LiveClientEvent): string {
  return JSON.stringify({ type });
}

function releasedOnce(peer: VoiceCallPeer): VoiceCallPeer {
  let released = false;

  return {
    ...peer,
    release: () => {
      if (released) return;
      released = true;
      peer.release();
    },
  };
}

function connectingInto(into: VoiceCallInto): VoiceCallState {
  return {
    stage: VOICE_CALL_STAGE.CONNECTING,
    agentId: into.agentId,
    taskId: into.taskId,
    callId: undefined,
    startedAt: undefined,
    microphoneMuted: false,
    speakerMuted: false,
  };
}

interface Attempt {
  readonly asked: number;
  made: VoiceCallPeer | undefined;
  abandoned: boolean;
  reached: VoiceCallReached;
  reported: boolean;
}

export function voiceCallSession(seams: VoiceCallSessionSeams): VoiceCallSession {
  let call: VoiceCallState | undefined;
  let attempt: Attempt | undefined;
  let generation = 0;
  let sessionStarted = false;

  const change = (next: VoiceCallState | undefined) => {
    call = next;
    seams.onChange(next);
  };

  const tell = (held: VoiceCallPeer, type: LiveClientEvent) => {
    if (held.channelOpen()) held.send(liveClientEvent(type));
  };

  const peerNow = () => attempt?.made;

  const report = (held: Attempt | undefined, end: VoiceCallEnd, failure?: VoiceCallFailure) => {
    if (held === undefined || held.reported || call === undefined) return;
    held.reported = true;
    seams.onEnded?.({
      agentId: call.agentId,
      callId: call.callId,
      reached: held.reached,
      end,
      failure,
      heard: held.made?.heard?.(),
      sent: held.made?.sent?.(),
    });
  };

  const drop = (asked: number, end: VoiceCallEnd, abandon = false, failure?: VoiceCallFailure) => {
    if (generation !== asked) return;
    generation += 1;
    const held = attempt;
    attempt = undefined;
    report(held, end, failure);

    if (held !== undefined && abandon) {
      held.abandoned = true;
      held.made?.silenceMicrophone(true);
    } else held?.made?.release();
    change(undefined);
  };

  const fail = (asked: number, failure: VoiceCallFailure, cause: unknown, words?: string) => {
    if (generation !== asked) return;
    drop(asked, VOICE_CALL_END.FAILED, false, failure);
    seams.onFailure(failure, cause, words);
  };

  const failUnstarted = (asked: number, cause: string) => {
    if (generation !== asked || call?.stage !== VOICE_CALL_STAGE.CONNECTING) return false;
    fail(asked, VOICE_CALL_FAILURE.NOT_STARTED, cause);

    return true;
  };

  const releaseAbandoned = (held: Attempt) => {
    if (held.abandoned) held.made?.release();
  };

  const eventsOf = (held: Attempt): VoiceCallPeerEvents => ({
    onMessage: (text) => {
      const type = liveEventType(text);

      if (type === LIVE_EVENT.CLOSED) {
        releaseAbandoned(held);

        if (!failUnstarted(held.asked, "closed")) drop(held.asked, VOICE_CALL_END.CLOSED);

        return;
      }

      if (type !== LIVE_EVENT.STARTED || generation !== held.asked || call === undefined) return;
      sessionStarted = true;
      held.reached = VOICE_CALL_REACHED.LIVE;

      if (held.made !== undefined && call.microphoneMuted) tell(held.made, LIVE_EVENT.MUTE);

      if (call.stage === VOICE_CALL_STAGE.CONNECTING) {
        change({ ...call, stage: VOICE_CALL_STAGE.LIVE, startedAt: seams.now() });
      }
    },
    onChannelOpen: () => {
      if (held.reached === VOICE_CALL_REACHED.ANSWERED)
        held.reached = VOICE_CALL_REACHED.CHANNEL_OPEN;

      if (!held.abandoned || held.made === undefined) return;
      tell(held.made, LIVE_EVENT.CLOSE);
      held.made.closeChannel();
    },
    onChannelClosed: () => {
      held.made?.release();

      if (!failUnstarted(held.asked, "closed")) drop(held.asked, VOICE_CALL_END.CHANNEL_CLOSED);
    },
    onFailed: () => {
      releaseAbandoned(held);
      fail(held.asked, VOICE_CALL_FAILURE.DROPPED, "failed");
    },
  });

  const readied = async (held: Attempt) => {
    const connected = await seams.connect(eventsOf(held));

    if ("refused" in connected) return connected;
    const made = releasedOnce(connected.peer);
    held.made = made;

    if (generation !== held.asked) return void made.release();
    made.silenceMicrophone(call?.microphoneMuted === true);
    made.silenceSpeaker(call?.speakerMuted === true);

    return { made, sdp: await made.offer() };
  };

  const open = async (held: Attempt, landing: Promise<VoiceCallInto | undefined>) => {
    const ready = readied(held);
    const into = await landing;

    if (into === undefined || generation !== held.asked) {
      if (generation === held.asked) drop(held.asked, VOICE_CALL_END.NOT_LANDED);
      void ready.then((got) =>
        got !== undefined && "made" in got ? got.made.release() : undefined,
      );

      return;
    }

    if (call === undefined) change(connectingInto(into));
    const got = await ready;

    if (got === undefined) return;

    if ("refused" in got) return fail(held.asked, got.refused, got.refused);
    const { made, sdp } = got;

    if (generation !== held.asked) return made.release();
    const answer = await seams.open({ agentId: into.agentId, sdp });

    if ("failure" in answer) {
      releaseAbandoned(held);

      return fail(held.asked, answer.failure, answer.failure, answer.words);
    }

    if (generation === held.asked && call !== undefined) change({ ...call, callId: answer.callId });
    held.reached = VOICE_CALL_REACHED.ANSWERED;
    setTimeout(() => failUnstarted(held.asked, "unstarted"), VOICE_CALL_CONNECT.STARTED_WITHIN_MS);
    await made.answer(answer.sdp);
  };

  const endAs = (end: VoiceCallEnd) => {
    const held = peerNow();

    if (held === undefined || !held.channelOpen()) return drop(generation, end, true);

    report(attempt, end);
    tell(held, LIVE_EVENT.CLOSE);
    held.closeChannel();

    if (call !== undefined) change({ ...call, stage: VOICE_CALL_STAGE.ENDING });
  };

  const end = () => endAs(VOICE_CALL_END.MEMBER);

  const attemptAfresh = (): Attempt => {
    if (call !== undefined) endAs(VOICE_CALL_END.REPLACED);
    else if (attempt !== undefined) drop(generation, VOICE_CALL_END.REPLACED);
    generation += 1;

    const held: Attempt = {
      asked: generation,
      made: undefined,
      abandoned: false,
      reached: VOICE_CALL_REACHED.CONNECTING,
      reported: false,
    };

    attempt = held;
    sessionStarted = false;

    return held;
  };

  const opened = (held: Attempt, landing: Promise<VoiceCallInto | undefined>) => {
    open(held, landing).catch((cause: unknown) => {
      releaseAbandoned(held);
      fail(held.asked, VOICE_CALL_FAILURE.NOT_STARTED, cause);
    });
  };

  const start = (into: VoiceCallInto) => {
    const held = attemptAfresh();
    change(connectingInto(into));
    opened(held, Promise.resolve(into));
  };

  const startLanding = (landing: Promise<VoiceCallInto | undefined>) => {
    opened(attemptAfresh(), landing);
  };

  const hangUp = () => {
    const held = peerNow();

    if (held !== undefined && held.channelOpen()) {
      tell(held, LIVE_EVENT.CLOSE);

      return drop(generation, VOICE_CALL_END.HANG_UP);
    }

    drop(generation, VOICE_CALL_END.HANG_UP, true);
  };

  const setMicrophoneMuted = (muted: boolean) => {
    if (call === undefined) return;
    const held = peerNow();
    held?.silenceMicrophone(muted);

    if (held !== undefined && sessionStarted)
      tell(held, muted ? LIVE_EVENT.MUTE : LIVE_EVENT.UNMUTE);
    change({ ...call, microphoneMuted: muted });
  };

  const setSpeakerMuted = (muted: boolean) => {
    if (call === undefined) return;
    peerNow()?.silenceSpeaker(muted);
    change({ ...call, speakerMuted: muted });
  };

  return {
    current: () => call,
    start,
    startLanding,
    end,
    hangUp,
    setMicrophoneMuted,
    setSpeakerMuted,
  };
}
