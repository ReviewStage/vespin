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
  RESUMED: "session.resumed",
  INSTRUCTIONS_APPEND: "session.instructions.append",
} as const;

type LiveClientEvent = (typeof LIVE_EVENT)["MUTE" | "UNMUTE" | "CLOSE"];

const LIVE_INSTRUCTIONS_MAX_CHARS = 1_500;

export const VOICE_CALL_FAILURE = {
  MICROPHONE_DENIED: "microphone-denied",
  MICROPHONE_FAILED: "microphone-failed",
  OPENAI_KEY_MISSING: "openai-key-missing",
  NOT_STARTED: "not-started",
  DROPPED: "dropped",
} as const;

export type VoiceCallFailure = (typeof VOICE_CALL_FAILURE)[keyof typeof VOICE_CALL_FAILURE];

export interface VoiceCallState {
  readonly stage: VoiceCallStage;
  readonly agentId: string;
  readonly taskId: string | null;
  readonly callId: string | undefined;
  readonly startedAt: number | undefined;
  readonly microphoneMuted: boolean;
  readonly speakerMuted: boolean;
  readonly video: boolean;
}

export interface VoiceCallInto {
  readonly agentId: string;
  readonly taskId: string | null;
  readonly starter?: string | undefined;
}

export interface VoiceCallPeerEvents {
  readonly onMessage: (text: string) => void;
  readonly onChannelOpen: () => void;
  readonly onChannelClosed: () => void;
  readonly onFailed: () => void;
}

export interface VoiceCallPeer<Screen = never> {
  readonly offer: () => Promise<string>;
  readonly answer: (sdp: string) => Promise<void>;
  readonly channelOpen: () => boolean;
  readonly send: (text: string) => void;
  readonly closeChannel: () => void;
  readonly silenceMicrophone: (muted: boolean) => void;
  readonly silenceSpeaker: (muted: boolean) => void;
  readonly videoAccepted?: () => boolean;
  readonly screen?: Screen | undefined;
  readonly release: () => void;
}

export type VoiceCallConnected<Screen = never> =
  | { readonly peer: VoiceCallPeer<Screen> }
  | {
      readonly refused:
        | typeof VOICE_CALL_FAILURE.MICROPHONE_DENIED
        | typeof VOICE_CALL_FAILURE.MICROPHONE_FAILED;
    };

type VoiceCallOpened =
  | { readonly callId: string; readonly sdp: string; readonly video?: true }
  | {
      readonly failure:
        | typeof VOICE_CALL_FAILURE.OPENAI_KEY_MISSING
        | typeof VOICE_CALL_FAILURE.NOT_STARTED;
      readonly words?: string | undefined;
    };

export interface VoiceCallSessionSeams<Screen = never> {
  readonly connect: (events: VoiceCallPeerEvents) => Promise<VoiceCallConnected<Screen>>;
  readonly open: (offer: {
    readonly agentId: string;
    readonly sdp: string;
    readonly starter: string | undefined;
  }) => Promise<VoiceCallOpened>;
  readonly now: () => number;
  readonly onChange: (call: VoiceCallState | undefined) => void;
  readonly onFailure: (failure: VoiceCallFailure, cause: unknown, words?: string) => void;
  readonly onResumed?: () => void;
}

export interface VoiceCallSession<Screen = never> {
  readonly current: () => VoiceCallState | undefined;
  readonly screen: () => Screen | undefined;
  readonly start: (into: VoiceCallInto) => void;
  readonly startLanding: (landing: Promise<VoiceCallInto | undefined>) => void;
  readonly end: () => void;
  readonly hangUp: () => void;
  readonly setMicrophoneMuted: (muted: boolean) => void;
  readonly setSpeakerMuted: (muted: boolean) => void;
  readonly instruct: (instruction: LiveInstruction) => boolean;
}

interface LiveInstruction {
  readonly eventId: string;
  readonly content: string;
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

function liveInstruction(instruction: LiveInstruction): string {
  return JSON.stringify({
    type: LIVE_EVENT.INSTRUCTIONS_APPEND,
    event_id: instruction.eventId,
    delegation_id: null,
    content: instruction.content.slice(0, LIVE_INSTRUCTIONS_MAX_CHARS),
  });
}

function releasedOnce<Screen>(peer: VoiceCallPeer<Screen>): VoiceCallPeer<Screen> {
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
    video: false,
  };
}

interface Attempt<Screen> {
  readonly asked: number;
  made: VoiceCallPeer<Screen> | undefined;
  abandoned: boolean;
  video: boolean;
}

export function voiceCallSession<Screen = never>(
  seams: VoiceCallSessionSeams<Screen>,
): VoiceCallSession<Screen> {
  let call: VoiceCallState | undefined;
  let attempt: Attempt<Screen> | undefined;
  let generation = 0;
  let sessionStarted = false;

  const change = (next: VoiceCallState | undefined) => {
    call = next;
    seams.onChange(next);
  };

  const tell = (held: VoiceCallPeer<Screen>, type: LiveClientEvent) => {
    if (held.channelOpen()) held.send(liveClientEvent(type));
  };

  const peerNow = () => attempt?.made;

  const drop = (asked: number, abandon = false) => {
    if (generation !== asked) return;
    generation += 1;
    const held = attempt;
    attempt = undefined;

    if (held !== undefined && abandon) {
      held.abandoned = true;
      held.made?.silenceMicrophone(true);
    } else held?.made?.release();
    change(undefined);
  };

  const fail = (asked: number, failure: VoiceCallFailure, cause: unknown, words?: string) => {
    if (generation !== asked) return;
    drop(asked);
    seams.onFailure(failure, cause, words);
  };

  const failUnstarted = (asked: number, cause: string) => {
    if (generation !== asked || call?.stage !== VOICE_CALL_STAGE.CONNECTING) return false;
    fail(asked, VOICE_CALL_FAILURE.NOT_STARTED, cause);

    return true;
  };

  const releaseAbandoned = (held: Attempt<Screen>) => {
    if (held.abandoned) held.made?.release();
  };

  const eventsOf = (held: Attempt<Screen>): VoiceCallPeerEvents => ({
    onMessage: (text) => {
      const type = liveEventType(text);

      if (type === LIVE_EVENT.CLOSED) {
        releaseAbandoned(held);

        if (!failUnstarted(held.asked, "closed")) drop(held.asked);

        return;
      }

      if (generation !== held.asked || call === undefined) return;

      if (type === LIVE_EVENT.RESUMED && sessionStarted) return seams.onResumed?.();

      if (type !== LIVE_EVENT.STARTED) return;
      sessionStarted = true;

      if (held.made !== undefined && call.microphoneMuted) tell(held.made, LIVE_EVENT.MUTE);

      const video = held.video && held.made?.videoAccepted?.() === true;

      if (call.stage === VOICE_CALL_STAGE.CONNECTING) {
        change({ ...call, stage: VOICE_CALL_STAGE.LIVE, startedAt: seams.now(), video });
      }
    },
    onChannelOpen: () => {
      if (!held.abandoned || held.made === undefined) return;
      tell(held.made, LIVE_EVENT.CLOSE);
      held.made.closeChannel();
    },
    onChannelClosed: () => {
      held.made?.release();

      if (!failUnstarted(held.asked, "closed")) drop(held.asked);
    },
    onFailed: () => {
      releaseAbandoned(held);
      fail(held.asked, VOICE_CALL_FAILURE.DROPPED, "failed");
    },
  });

  const readied = async (held: Attempt<Screen>) => {
    const connected = await seams.connect(eventsOf(held));

    if ("refused" in connected) return connected;
    const made = releasedOnce(connected.peer);
    held.made = made;

    if (generation !== held.asked) return void made.release();
    made.silenceMicrophone(call?.microphoneMuted === true);
    made.silenceSpeaker(call?.speakerMuted === true);

    return { made, sdp: await made.offer() };
  };

  const open = async (held: Attempt<Screen>, landing: Promise<VoiceCallInto | undefined>) => {
    const ready = readied(held);
    const into = await landing;

    if (into === undefined || generation !== held.asked) {
      if (generation === held.asked) drop(held.asked);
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
    const answer = await seams.open({ agentId: into.agentId, sdp, starter: into.starter });

    if ("failure" in answer) {
      releaseAbandoned(held);

      return fail(held.asked, answer.failure, answer.failure, answer.words);
    }

    held.video = answer.video === true;

    if (generation === held.asked && call !== undefined) change({ ...call, callId: answer.callId });
    await made.answer(answer.sdp);
  };

  const end = () => {
    const held = peerNow();

    if (held === undefined || !held.channelOpen()) return drop(generation, true);
    tell(held, LIVE_EVENT.CLOSE);
    held.closeChannel();

    if (call !== undefined) change({ ...call, stage: VOICE_CALL_STAGE.ENDING });
  };

  const attemptAfresh = (): Attempt<Screen> => {
    if (call !== undefined) end();
    else if (attempt !== undefined) drop(generation);
    generation += 1;

    const held: Attempt<Screen> = {
      asked: generation,
      made: undefined,
      abandoned: false,
      video: false,
    };

    attempt = held;
    sessionStarted = false;

    return held;
  };

  const opened = (held: Attempt<Screen>, landing: Promise<VoiceCallInto | undefined>) => {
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

      return drop(generation);
    }

    drop(generation, true);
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

  const instruct = (instruction: LiveInstruction): boolean => {
    const held = peerNow();

    if (held === undefined || !sessionStarted || !held.channelOpen()) return false;
    held.send(liveInstruction(instruction));

    return true;
  };

  return {
    current: () => call,
    screen: () => peerNow()?.screen,
    start,
    startLanding,
    end,
    hangUp,
    setMicrophoneMuted,
    setSpeakerMuted,
    instruct,
  };
}
