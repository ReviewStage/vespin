import { AGENT_BOUNDS, VOICE_SPEAKER, type VoiceSpeaker } from "@repo/features/agent-wire";
import { EXCESS_KEYS, unparsedWire, type WireValue } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Result, Schema, Stream } from "effect";
import { LIVE_SIDEBAND_EVENT } from "./live-sideband.js";
import { bytesOf } from "./voice-instructions.js";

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

const LIVE_APPEND_MAX_BYTES = 500;

const REPLY_MAX_APPENDS = 4;

const HANDOFF_LABEL = {
  DEVELOPER: "The developer said:",
  VOICE: "The call's voice assistant, which sees any screen the developer shares, said:",
} as const;

export const VOICE_INPUT = {
  LIVE: "live",
  AGENT: "agent",
} as const;

export const AGENT_TURN = {
  STARTED: "started",
  PROGRESS: "progress",
  REPLY: "reply",
  ENDED: "ended",
} as const;

export type AgentTurnEvent =
  | {
      readonly kind: typeof AGENT_TURN.STARTED;
      readonly delegationId?: string;
    }
  | { readonly kind: typeof AGENT_TURN.PROGRESS; readonly step: string }
  | { readonly kind: typeof AGENT_TURN.REPLY; readonly text: string }
  | { readonly kind: typeof AGENT_TURN.ENDED };

export type VoiceInput =
  | { readonly from: typeof VOICE_INPUT.LIVE; readonly body: WireValue }
  | { readonly from: typeof VOICE_INPUT.AGENT; readonly event: AgentTurnEvent };

export const VOICE_OUTPUT = {
  RECORD: "record",
  SEND: "send",
  QUEUE: "queue",
  TELL: "tell",
} as const;

interface LiveAppend {
  readonly type: (typeof LIVE_CLIENT_EVENT)[keyof typeof LIVE_CLIENT_EVENT];
  readonly delegation_id: string | null;
  readonly content: string;
}

export type VoiceOutput =
  | {
      readonly kind: typeof VOICE_OUTPUT.RECORD;
      readonly speaker: VoiceSpeaker;
      readonly id: string;
      readonly text: string;
      readonly fromMs: number | undefined;
      readonly toMs: number | undefined;
      readonly eventId: string;
    }
  | {
      readonly kind: typeof VOICE_OUTPUT.SEND | typeof VOICE_OUTPUT.QUEUE;
      readonly text: string;
      readonly delegationId: string;
      readonly lines: readonly string[];
    }
  | { readonly kind: typeof VOICE_OUTPUT.TELL; readonly event: LiveAppend };

export interface StoredVoiceLine {
  readonly speaker: VoiceSpeaker;
  readonly id: string;
  readonly text: string;
  readonly fromMs: number | undefined;
  readonly toMs: number | undefined;
  readonly eventId: string | undefined;
  readonly delegated: boolean;
}

export interface VoiceCallStart {
  readonly agentWorking: boolean;
  readonly answering: string | null;
  readonly lineId: (eventId: string) => string;
  readonly lines: readonly StoredVoiceLine[];
  readonly delegations: ReadonlySet<string>;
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
  readonly eventId: string;
}

interface Resume {
  readonly eventId: string;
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
  readonly resuming: { readonly [speaker in VoiceSpeaker]: Resume | undefined };
  readonly handedOn: ReadonlySet<string>;
  readonly heard: readonly Line[];
  readonly voiced: Line | undefined;
  readonly described: readonly Line[];
  readonly open: EachSpeaker;
  readonly sealed: EachSpeaker;
  readonly working: boolean;
  readonly answering: string | null;
  readonly step: string | null;
}

type ReadInput =
  | { readonly from: typeof VOICE_INPUT.LIVE; readonly event: LiveServerEvent }
  | Exclude<VoiceInput, { readonly from: typeof VOICE_INPUT.LIVE }>;

const SENTENCES = new Intl.Segmenter("en", { granularity: "sentence" });

const WORDS = new Intl.Segmenter("en", { granularity: "word" });

const ELLIPSIS = "…";

function prefixWithin(pieces: Iterable<string>, maxBytes: number): string {
  let kept = "";

  for (const piece of pieces) {
    if (bytesOf(kept + piece) > maxBytes) break;
    kept += piece;
  }

  return kept;
}

function segmentsOf(segmenter: Intl.Segmenter, text: string): Iterable<string> {
  return Array.from(segmenter.segment(text), ({ segment }) => segment);
}

function cutWithin(sentence: string, maxBytes: number): string {
  const room = maxBytes - bytesOf(ELLIPSIS);
  const words = prefixWithin(segmentsOf(WORDS, sentence.trim()), room);
  const cut = words === "" ? prefixWithin(sentence.trim(), room) : words;

  return `${cut.trimEnd()}${ELLIPSIS}`;
}

function piecesWithin(text: string, maxBytes: number, maxPieces: number): readonly string[] {
  const pieces: string[] = [];
  let piece = "";

  for (const sentence of segmentsOf(SENTENCES, text.trim())) {
    if (bytesOf(piece + sentence) <= maxBytes) {
      piece += sentence;
      continue;
    }

    if (piece !== "") pieces.push(piece.trimEnd());
    piece = sentence;

    if (bytesOf(sentence) > maxBytes) {
      pieces.push(cutWithin(sentence, maxBytes));
      piece = "";
    }

    if (pieces.length >= maxPieces) break;
  }

  if (piece.trim() !== "") pieces.push(piece.trimEnd());

  return pieces.slice(0, maxPieces);
}

function tell(
  type: LiveAppend["type"],
  delegationId: string | null,
  content: string,
  maxAppends = 1,
): readonly VoiceOutput[] {
  return piecesWithin(content, LIVE_APPEND_MAX_BYTES, maxAppends).map((piece) => ({
    kind: VOICE_OUTPUT.TELL,
    event: { type, delegation_id: delegationId, content: piece },
  }));
}

type Step = readonly [VoiceState, readonly VoiceOutput[]];

function workingLine(step: string | null): string {
  return step === null
    ? "The agent is still working on the earlier request. Your request is queued for when it finishes."
    : `The agent is still working on the earlier request; its latest step: ${step}. Your request is queued for when it finishes.`;
}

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
        eventId: line.eventId,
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

function stood(state: VoiceState): Step {
  return [state, []];
}

function openLine(state: VoiceState, speaker: VoiceSpeaker): Line | undefined {
  return state.open[speaker] ? growingLine(state, speaker) : undefined;
}

function replayed(resume: Resume, eventId: string, endMs: number | undefined): boolean {
  if (eventId === resume.eventId) return true;

  return endMs !== undefined && resume.endMs !== undefined && endMs <= resume.endMs;
}

function laterEnd(standing: number | undefined, given: number | undefined): number | undefined {
  return standing === undefined || given === undefined
    ? (standing ?? given)
    : Math.max(standing, given);
}

function heardFragment(state: VoiceState, delta: TranscriptDelta): Step {
  const speaker = SPEAKER_OF_DELTA[delta.type];
  const endMs = delta.end_ms ?? delta.start_ms;
  const resume = state.resuming[speaker];

  if (resume !== undefined) {
    const passedBy = replayed(resume, delta.event_id, endMs);

    const resuming = {
      ...state.resuming,
      [speaker]: passedBy && delta.event_id !== resume.eventId ? resume : undefined,
    };

    if (passedBy) return [{ ...state, resuming }, []];

    return heardFragment({ ...state, resuming }, delta);
  }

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
      eventId: delta.event_id,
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
    eventId: delta.event_id,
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

function describedWithin(lines: readonly Line[], maxChars: number): string {
  const kept: string[] = [];
  let room = maxChars;

  for (const line of lines.toReversed()) {
    const text = line.recorded;

    if (text === "") continue;

    if (text.length + 1 > room) {
      if (kept.length === 0) kept.push(`${ELLIPSIS}${text.slice(text.length - room + 1)}`);
      break;
    }

    kept.push(text);
    room -= text.length + 1;
  }

  return kept.toReversed().join(" ");
}

function handoffText(said: string, described: string): string {
  if (described === "") return said;
  const voice = `${HANDOFF_LABEL.VOICE} ${described}`;

  return said === "" ? voice : `${HANDOFF_LABEL.DEVELOPER} ${said}\n\n${voice}`;
}

function delegated(state: VoiceState, delegationId: string): Step {
  if (state.handedOn.has(delegationId)) return stood(state);
  const closed = { ...state, open: { ...state.open, [VOICE_SPEAKER.CALLER]: false } };

  const lines = closed.heard.filter((line) => line.recorded !== "");
  const said = lines.map((line) => line.recorded).join(" ");
  const text = handoffText(said, describedWithin(closed.described, AGENT_BOUNDS.MAX_MESSAGE_CHARS));

  if (text === "") {
    return [
      closed,
      tell(
        LIVE_CLIENT_EVENT.THINKING_APPEND,
        delegationId,
        "Nothing was transcribed for this request yet, so it was not passed to the agent.",
      ),
    ];
  }

  const message = { text, delegationId, lines: lines.map((line) => line.id) };
  const taken = { ...closed, heard: [], described: [] };

  if (state.working) {
    return [
      taken,
      [
        { kind: VOICE_OUTPUT.QUEUE, ...message },
        ...tell(LIVE_CLIENT_EVENT.THINKING_APPEND, delegationId, workingLine(state.step)),
      ],
    ];
  }

  return [
    { ...taken, working: true, answering: delegationId },
    [{ kind: VOICE_OUTPUT.SEND, ...message }],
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

function followedAgent(state: VoiceState, event: AgentTurnEvent): Step {
  switch (event.kind) {
    case AGENT_TURN.STARTED:
      return [{ ...state, working: true, answering: event.delegationId ?? state.answering }, []];
    case AGENT_TURN.PROGRESS:
      return [{ ...state, step: event.step }, []];
    case AGENT_TURN.REPLY:
      return [
        state,
        tell(LIVE_CLIENT_EVENT.COMMENTARY_APPEND, state.answering, event.text, REPLY_MAX_APPENDS),
      ];
    case AGENT_TURN.ENDED:
      return [{ ...state, working: false, answering: null, step: null }, []];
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

function storedLine(line: StoredVoiceLine, eventId: string): Line {
  return {
    speaker: line.speaker,
    id: line.id,
    text: line.text,
    recorded: line.text,
    startMs: line.fromMs,
    endMs: line.toMs,
    eventId,
  };
}

function resumeOf(lines: readonly StoredVoiceLine[], speaker: VoiceSpeaker): Resume | undefined {
  const newest = lines.findLast((line) => line.speaker === speaker);

  return newest?.eventId === undefined
    ? undefined
    : { eventId: newest.eventId, endMs: newest.toMs };
}

function startedVoiceLoop(start: VoiceCallStart): VoiceState {
  const named = start.lines.flatMap((line) =>
    line.eventId === undefined ? [] : [storedLine(line, line.eventId)],
  );

  const newest = start.lines.at(-1);
  const voiced = named.findLast((line) => line.speaker === VOICE_SPEAKER.VOICE);
  const sinceHandoff = start.lines.slice(start.lines.findLastIndex((line) => line.delegated) + 1);

  return {
    lineId: start.lineId,
    resuming: {
      [VOICE_SPEAKER.CALLER]: resumeOf(start.lines, VOICE_SPEAKER.CALLER),
      [VOICE_SPEAKER.VOICE]: resumeOf(start.lines, VOICE_SPEAKER.VOICE),
    },
    handedOn: start.delegations,
    heard: named.filter(
      (line) =>
        line.speaker === VOICE_SPEAKER.CALLER &&
        start.lines.some((stored) => stored.id === line.id && !stored.delegated),
    ),
    voiced,
    described: sinceHandoff.flatMap((line) =>
      line.speaker === VOICE_SPEAKER.VOICE && line.eventId !== undefined
        ? [storedLine(line, line.eventId)]
        : [],
    ),
    open:
      newest === undefined || newest.delegated
        ? NO_SPEAKER
        : { ...NO_SPEAKER, [newest.speaker]: true },
    sealed: NO_SPEAKER,
    working: start.agentWorking,
    answering: start.answering,
    step: null,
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
