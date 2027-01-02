import { VOICE_SPEAKER, type VoiceSpeaker } from "@repo/features/agent-wire";
import { EXCESS_KEYS, unparsedWire, type WireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Result, Schema, Stream } from "effect";
import type { CommentaryAppendEvent, ThinkingAppendEvent } from "openai/resources/live/live";
import { LIVE_SIDEBAND_EVENT } from "./live-sideband.js";
import { fittedTo } from "./voice-tokens.js";

const LIVE_SERVER_EVENT = {
  INPUT_TRANSCRIPT_DELTA: LIVE_SIDEBAND_EVENT.INPUT_TRANSCRIPT_DELTA,
  OUTPUT_TRANSCRIPT_DELTA: LIVE_SIDEBAND_EVENT.OUTPUT_TRANSCRIPT_DELTA,
  DELEGATION_CREATED: LIVE_SIDEBAND_EVENT.DELEGATION_CREATED,
  PAUSED: LIVE_SIDEBAND_EVENT.PAUSED,
  CLOSED: LIVE_SIDEBAND_EVENT.CLOSED,
} as const;

const LIVE_CLIENT_EVENT = {
  THINKING_APPEND: "session.thinking.append",
  COMMENTARY_APPEND: LIVE_SIDEBAND_EVENT.COMMENTARY_APPEND,
} as const;

const LIVE_APPEND_MAX_TOKENS = 500;

const NOTHING_HEARD =
  "Nothing was transcribed for this request yet, so it was not passed to the agent.";

const REFUSED =
  "This request could not be handed to the agent, so nothing is being done about it. Tell the developer, and ask them to say it again.";

const HANDOFF_LABEL = {
  DEVELOPER: "The developer said:",
  VOICE: "The call's voice assistant said:",
} as const;

export const VOICE_INPUT = {
  LIVE: "live",
  AGENT: "agent",
} as const;

export const AGENT_TURN = {
  PROGRESS: "progress",
  REPLY: "reply",
  REFUSED: "refused",
  FAILED: "failed",
  STOPPED: "stopped",
  EMPTY: "empty",
} as const;

const UNANSWERED = {
  [AGENT_TURN.FAILED]:
    "The agent's turn failed before it answered this request, so there is no result yet. Tell the developer.",
  [AGENT_TURN.STOPPED]:
    "The agent's turn was stopped before it answered this request, so there is no result. Tell the developer.",
  [AGENT_TURN.EMPTY]:
    "The agent finished its turn on this request, but there is no reply to read out. Tell the developer.",
} as const;

const PROGRESS_LEAD = "The agent is still working on this request. Latest step:";

export type AgentTurnEvent =
  | {
      readonly kind: typeof AGENT_TURN.PROGRESS;
      readonly step: string;
      readonly delegationId: string;
    }
  | {
      readonly kind: typeof AGENT_TURN.REPLY;
      readonly text: string;
      readonly delegationId: string | undefined;
    }
  | { readonly kind: typeof AGENT_TURN.REFUSED; readonly delegationId: string }
  | { readonly kind: keyof typeof UNANSWERED; readonly delegationId: string };

export type VoiceInput =
  | { readonly from: typeof VOICE_INPUT.LIVE; readonly body: WireValue }
  | { readonly from: typeof VOICE_INPUT.AGENT; readonly event: AgentTurnEvent };

export const VOICE_OUTPUT = {
  RECORD: "record",
  SEND: "send",
  TELL: "tell",
} as const;

type LiveAppend = ThinkingAppendEvent | CommentaryAppendEvent;

export type VoiceOutput =
  | {
      readonly kind: typeof VOICE_OUTPUT.RECORD;
      readonly speaker: VoiceSpeaker;
      readonly id: string;
      readonly text: string;
      readonly fromMs: number | undefined;
      readonly toMs: number | undefined;
    }
  | {
      readonly kind: typeof VOICE_OUTPUT.SEND;
      readonly text: string;
      readonly delegationId: string;
      readonly lines: readonly string[];
    }
  | { readonly kind: typeof VOICE_OUTPUT.TELL; readonly event: LiveAppend };

export interface VoiceCallStart {
  readonly lineId: (eventId: string) => string;
}

const fragmentSpan = {
  start_ms: Schema.optionalKey(Schema.Finite),
  end_ms: Schema.optionalKey(Schema.Finite),
};

const liveServerEventSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal(LIVE_SERVER_EVENT.INPUT_TRANSCRIPT_DELTA),
    event_id: Schema.String,
    delta: Schema.String,
    ...fragmentSpan,
  }),
  Schema.Struct({
    type: Schema.Literal(LIVE_SERVER_EVENT.OUTPUT_TRANSCRIPT_DELTA),
    event_id: Schema.String,
    delta: Schema.String,
    ...fragmentSpan,
  }),
  Schema.Struct({
    type: Schema.Literal(LIVE_SERVER_EVENT.DELEGATION_CREATED),
    delegation: Schema.Struct({ id: Schema.String }),
  }),
  Schema.Struct({ type: Schema.Literal(LIVE_SERVER_EVENT.PAUSED) }),
  Schema.Struct({ type: Schema.Literal(LIVE_SERVER_EVENT.CLOSED) }),
]);

type LiveServerEvent = typeof liveServerEventSchema.Type;

const readLiveEvent = readEither(liveServerEventSchema, { excess: EXCESS_KEYS.DROP });

interface Line {
  readonly speaker: VoiceSpeaker;
  readonly id: string;
  readonly text: string;
  readonly recorded: string;
  readonly startMs: number | undefined;
  readonly endMs: number | undefined;
}

type EachSpeaker = { readonly [speaker in VoiceSpeaker]: boolean };

const NO_SPEAKER: EachSpeaker = { [VOICE_SPEAKER.CALLER]: false, [VOICE_SPEAKER.VOICE]: false };

const EVERY_SPEAKER: EachSpeaker = { [VOICE_SPEAKER.CALLER]: true, [VOICE_SPEAKER.VOICE]: true };

const OTHER_SPEAKER = {
  [VOICE_SPEAKER.CALLER]: VOICE_SPEAKER.VOICE,
  [VOICE_SPEAKER.VOICE]: VOICE_SPEAKER.CALLER,
} as const;

interface VoiceState {
  readonly lineId: (eventId: string) => string;
  readonly heard: readonly Line[];
  readonly voiced: Line | undefined;
  readonly described: readonly Line[];
  readonly open: EachSpeaker;
  readonly sealed: EachSpeaker;
  readonly answering: string | null;
}

type ReadInput =
  | { readonly from: typeof VOICE_INPUT.LIVE; readonly event: LiveServerEvent }
  | Exclude<VoiceInput, { readonly from: typeof VOICE_INPUT.LIVE }>;

function tell(type: LiveAppend["type"], delegationId: string | null, content: string): VoiceOutput {
  return {
    kind: VOICE_OUTPUT.TELL,
    event: {
      type,
      delegation_id: delegationId,
      content: fittedTo(content, LIVE_APPEND_MAX_TOKENS),
    },
  };
}

type Step = readonly [VoiceState, readonly VoiceOutput[]];

const SPEAKER_OF_DELTA = {
  [LIVE_SERVER_EVENT.INPUT_TRANSCRIPT_DELTA]: VOICE_SPEAKER.CALLER,
  [LIVE_SERVER_EVENT.OUTPUT_TRANSCRIPT_DELTA]: VOICE_SPEAKER.VOICE,
} as const;

type TranscriptDelta = Extract<
  LiveServerEvent,
  {
    readonly type:
      | typeof LIVE_SERVER_EVENT.INPUT_TRANSCRIPT_DELTA
      | typeof LIVE_SERVER_EVENT.OUTPUT_TRANSCRIPT_DELTA;
  }
>;

function recorded(line: Line): readonly [Line, readonly VoiceOutput[]] {
  const text = line.text.trim();

  if (text === "" || text === line.recorded) return [line, []];

  return [
    { ...line, recorded: text },
    [
      {
        kind: VOICE_OUTPUT.RECORD,
        speaker: line.speaker,
        id: line.id,
        text,
        fromMs: line.startMs,
        toMs: line.endMs,
      },
    ],
  ];
}

function growingLine(state: VoiceState, speaker: VoiceSpeaker): Line | undefined {
  return speaker === VOICE_SPEAKER.CALLER ? state.heard.at(-1) : state.voiced;
}

function withLine(state: VoiceState, line: Line, opened: boolean): VoiceState {
  if (line.speaker === VOICE_SPEAKER.VOICE) {
    const described = opened
      ? [...state.described, line]
      : state.described.map((kept) => (kept.id === line.id ? line : kept));

    return { ...state, voiced: line, described };
  }

  return { ...state, heard: opened ? [...state.heard, line] : [...state.heard.slice(0, -1), line] };
}

function openLine(state: VoiceState, speaker: VoiceSpeaker): Line | undefined {
  return state.open[speaker] ? growingLine(state, speaker) : undefined;
}

function laterEnd(standing: number | undefined, given: number | undefined): number | undefined {
  return standing === undefined || given === undefined
    ? (standing ?? given)
    : Math.max(standing, given);
}

function heardFragment(state: VoiceState, delta: TranscriptDelta): Step {
  const speaker = SPEAKER_OF_DELTA[delta.type];
  const endMs = delta.end_ms ?? delta.start_ms;
  const own = growingLine(state, speaker);
  const other = openLine(state, OTHER_SPEAKER[speaker]);

  const late =
    other?.startMs !== undefined && delta.start_ms !== undefined && delta.start_ms < other.startMs;

  const overlaps =
    other?.endMs !== undefined && delta.start_ms !== undefined && delta.start_ms <= other.endMs;

  const turned = other !== undefined && !overlaps;

  const grows =
    own !== undefined && ((late && !state.sealed[speaker]) || (state.open[speaker] && !turned));

  if (grows) {
    const [kept, outputs] = recorded({
      ...own,
      text: own.text + delta.delta,
      startMs: own.startMs ?? delta.start_ms,
      endMs: laterEnd(own.endMs, endMs),
    });

    return [withLine(state, kept, false), outputs];
  }

  const [kept, opening] = recorded({
    speaker,
    id: state.lineId(delta.event_id),
    text: delta.delta,
    recorded: "",
    startMs: delta.start_ms,
    endMs,
  });

  const open = turned ? NO_SPEAKER : state.open;

  const opened = withLine(state, kept, true);

  return [
    {
      ...opened,
      open: { ...open, [speaker]: true },
      sealed: { ...state.sealed, [speaker]: false },
    },
    opening,
  ];
}

function handoffText(said: string, described: string): string {
  return described === ""
    ? said
    : `${HANDOFF_LABEL.DEVELOPER} ${said}\n\n${HANDOFF_LABEL.VOICE} ${described}`;
}

function delegated(state: VoiceState, delegationId: string): Step {
  const closed = {
    ...state,
    open: NO_SPEAKER,
    sealed: { ...state.sealed, [VOICE_SPEAKER.VOICE]: true },
  };

  const lines = closed.heard.filter((line) => line.recorded !== "");
  const said = lines.map((line) => line.recorded).join(" ");

  if (said === "") {
    return [closed, [tell(LIVE_CLIENT_EVENT.THINKING_APPEND, delegationId, NOTHING_HEARD)]];
  }

  const described = closed.described.map((line) => line.recorded).join(" ");

  return [
    { ...closed, heard: [], described: [], answering: delegationId },
    [
      {
        kind: VOICE_OUTPUT.SEND,
        text: handoffText(said, described.trim()),
        delegationId,
        lines: lines.map((line) => line.id),
      },
    ],
  ];
}

function heardLive(state: VoiceState, event: LiveServerEvent): Step {
  switch (event.type) {
    case LIVE_SERVER_EVENT.INPUT_TRANSCRIPT_DELTA:
    case LIVE_SERVER_EVENT.OUTPUT_TRANSCRIPT_DELTA:
      return heardFragment(state, event);
    case LIVE_SERVER_EVENT.DELEGATION_CREATED:
      return delegated(state, event.delegation.id);
    case LIVE_SERVER_EVENT.PAUSED:
      return [{ ...state, open: NO_SPEAKER, sealed: EVERY_SPEAKER }, []];
    case LIVE_SERVER_EVENT.CLOSED:
      return [state, []];
  }
}

function superseded(state: VoiceState, delegationId: string | undefined): boolean {
  return delegationId !== undefined && state.answering !== null && delegationId !== state.answering;
}

function followedAgent(state: VoiceState, event: AgentTurnEvent): Step {
  switch (event.kind) {
    case AGENT_TURN.PROGRESS:
      return [
        state,
        superseded(state, event.delegationId)
          ? []
          : [
              tell(
                LIVE_CLIENT_EVENT.THINKING_APPEND,
                event.delegationId,
                `${PROGRESS_LEAD} ${event.step}`,
              ),
            ],
      ];
    case AGENT_TURN.REPLY:
      return [
        state,
        superseded(state, event.delegationId)
          ? []
          : [tell(LIVE_CLIENT_EVENT.COMMENTARY_APPEND, event.delegationId ?? null, event.text)],
      ];
    case AGENT_TURN.REFUSED:
      return [
        state.answering === event.delegationId ? { ...state, answering: null } : state,
        [tell(LIVE_CLIENT_EVENT.COMMENTARY_APPEND, event.delegationId, REFUSED)],
      ];
    case AGENT_TURN.FAILED:
    case AGENT_TURN.STOPPED:
    case AGENT_TURN.EMPTY:
      return [
        state,
        superseded(state, event.delegationId)
          ? []
          : [tell(LIVE_CLIENT_EVENT.COMMENTARY_APPEND, event.delegationId, UNANSWERED[event.kind])],
      ];
  }
}

function readInput(input: VoiceInput): ReadInput | undefined {
  if (input.from !== VOICE_INPUT.LIVE) return input;
  const event = Result.getOrUndefined(readLiveEvent(unparsedWire(input.body)));

  return event === undefined ? undefined : { from: VOICE_INPUT.LIVE, event };
}

function stepped(state: VoiceState, input: ReadInput): Step {
  switch (input.from) {
    case VOICE_INPUT.LIVE:
      return heardLive(state, input.event);
    case VOICE_INPUT.AGENT:
      return followedAgent(state, input.event);
  }
}

function startedVoiceLoop(start: VoiceCallStart): VoiceState {
  return {
    lineId: start.lineId,
    heard: [],
    voiced: undefined,
    described: [],
    open: NO_SPEAKER,
    sealed: NO_SPEAKER,
    answering: null,
  };
}

export function voiceDelegations<E, R>(
  inputs: Stream.Stream<VoiceInput, E, R>,
  start: VoiceCallStart,
): Stream.Stream<VoiceOutput, E, R> {
  return inputs.pipe(
    Stream.map(readInput),
    Stream.filter((input): input is ReadInput => input !== undefined),
    Stream.takeUntil(
      (input) => input.from === VOICE_INPUT.LIVE && input.event.type === LIVE_SERVER_EVENT.CLOSED,
      { excludeLast: true },
    ),
    Stream.mapAccum(() => startedVoiceLoop(start), stepped),
  );
}
