import { type AgentBoot, bootHolds } from "@repo/features/agent-boot";
import type { AgentQueue } from "@repo/features/agent-queue-wire";
import { agentAtWork } from "@repo/features/agent-status";
import type { TranscriptHead } from "@repo/features/agent-transcript-live";
import type { AgentTranscriptKey, SendingMessage } from "@repo/features/agent-view";
import {
  AGENT_LAUNCH,
  AGENT_STATUS,
  type AgentContext,
  type AgentFailure,
  type AgentPayer,
  type AgentStandingCall,
  type AgentStatus,
  type AgentSubagentStanding,
  type AgentSwitchReach,
  type AgentTranscriptMessage,
  type AgentUsage,
  type HostAsleep,
} from "@repo/features/agent-wire";
import type { DeviceLaunchStep, DeviceLaunchUnstarted } from "@repo/features/device-agent-wire";
import { type MessageReactions, messageReactionsOf } from "@repo/features/message-reactions";
import { SURFACE_FAMILY, type SurfaceKind } from "@repo/features/surface-open";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { transcriptQuery, useTransportLiveRead } from "@repo/host/react";
import { WINDOW_READ } from "@repo/host/read-window";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readFailedWith } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useShownWhileKept } from "../kept-pool.js";
import {
  jsonBytes,
  PANEL_SPAN,
  PANEL_SPAN_ATTRIBUTE,
  recordPanelSpan,
  TRANSCRIPT_PATH,
  TRANSCRIPT_PATH_ATTRIBUTE,
} from "../panel-spans.js";
import { usePoolRows, usePoolTurnsRows } from "../pool-rows.js";
import { beginSurfaceOpen, endSurfaceOpen, type SurfaceOpening } from "../surface-open-span.js";
import type { AgentRun } from "./agent-model.js";

export interface AgentTranscriptControl {
  messages: readonly AgentTranscriptMessage[];
  failure: AgentFailure | undefined;
  hostLost: { readonly host: string } | undefined;
  hostAsleep: HostAsleep | undefined;
  usage: AgentUsage | undefined;
  payer: AgentPayer | undefined;
  payerSubscriptionId: string | undefined;
  switchReach: AgentSwitchReach | undefined;
  context: AgentContext | undefined;
  runStartedAt: number | undefined;
  pageStatus: AgentStatus | undefined;
  statusKept: boolean;
  caughtUp: boolean;
  hasOlder: boolean;
  loadingOlder: boolean;
  olderFailed: boolean;
  olderFailedWith: unknown;
  loadOlder: () => void;
  pages: number;
  pageTitle: string | undefined;
  subagentTitles: ReadonlyMap<string, string>;
  delegations: ReadonlyMap<string, number>;
  subagents: ReadonlyMap<string, AgentSubagentStanding>;
  calls: readonly AgentStandingCall[];
  reactions: MessageReactions;
  queue: AgentQueue | undefined;
  sending: readonly SendingMessage[];
  boot: AgentBoot | undefined;
  launchStopped: DeviceLaunchStep | undefined;
  launchUnstarted: DeviceLaunchUnstarted | undefined;
  reading: boolean;
  failed: boolean;
  failedWith: unknown;
  onRetry: () => void;
}

const NO_MESSAGES: readonly AgentTranscriptMessage[] = [];

type PooledTurn = PoolKindRows[typeof POOL_KIND.TURN];

type TranscriptWord = TranscriptHead & { readonly caughtUp: boolean };

function useKeptHead(
  agentId: string,
  drawn: boolean,
  settled: boolean,
): TranscriptWord | undefined {
  const window = usePoolRows(
    POOL_KIND.TRANSCRIPT_HEAD,
    POOL_INDEX.AGENT,
    drawn ? agentId : undefined,
  );

  const head = window.status === WINDOW_READ.ROWS ? window.rows[0]?.head : undefined;

  return useMemo(
    () => (head === undefined ? undefined : { ...head, caughtUp: settled }),
    [head, settled],
  );
}

const turnMessages = new WeakMap<PooledTurn, AgentTranscriptMessage>();

function messageOfTurn(turn: PooledTurn): AgentTranscriptMessage {
  const held = turnMessages.get(turn);

  if (held !== undefined) return held;
  const { agentId: _agentId, call: _call, ...message } = turn;

  turnMessages.set(turn, message);

  return message;
}

function messagesOfTurns(turns: readonly PooledTurn[]): readonly AgentTranscriptMessage[] {
  return turns.toSorted((one, other) => one.seq - other.seq).map(messageOfTurn);
}

function useTurnsTranscript(transcript: AgentTranscriptKey, drawn: boolean) {
  const { window, retry } = usePoolTurnsRows(drawn ? transcript : undefined);
  const turns = window.status === WINDOW_READ.ROWS ? window.rows : undefined;

  const messages = useMemo(
    () => (turns === undefined ? undefined : messagesOfTurns(turns)),
    [turns],
  );

  const olderRead = useMutation(actMutation(ACT_KIND.POOL_TURNS_OLDER));
  const { mutate: readOlder, isPending, isError } = olderRead;
  const { agentId, callId } = transcript;
  const [doneOn, setDoneOn] = useState<readonly PooledTurn[] | undefined>(undefined);
  const more = turns === undefined || doneOn !== turns;

  const loadOlder = useCallback(() => {
    if (isPending || !more) return;
    const askedOn = turns;
    readOlder(callId === undefined ? { agentId } : { agentId, call: callId }, {
      onSuccess: (answer) => {
        if ("more" in answer && !answer.more) setDoneOn(askedOn);
      },
    });
  }, [readOlder, isPending, more, agentId, callId, turns]);

  return {
    messages,
    drawing: {
      some: messages !== undefined && messages.length > 0,
      newest: window.status === WINDOW_READ.ROWS && window.settled,
    },
    failed: window.status === WINDOW_READ.FAILED,
    retry,
    hasOlder: messages !== undefined && messages.length > 0 && more,
    loadingOlder: isPending,
    olderFailed: isError,
    olderFailedWith: readFailedWith(olderRead),
    loadOlder,
  };
}

const NO_SENDING: readonly SendingMessage[] = [];

const NO_CALLS: readonly AgentStandingCall[] = [];

interface HoldTiming {
  readonly startedAt: number;
  readonly held: boolean;
  readonly opening: SurfaceOpening | undefined;
  painted: boolean;
  caughtUp: boolean;
  openDrawn: boolean;
  holders: number;
}

const holdsTimed = new Map<string, Map<string | undefined, HoldTiming>>();

type TimedTranscript = Pick<AgentTranscriptKey, "agentId" | "callId">;

function joinedTiming(transcript: TimedTranscript, begun: () => HoldTiming): HoldTiming {
  const calls = holdsTimed.get(transcript.agentId) ?? new Map<string | undefined, HoldTiming>();
  holdsTimed.set(transcript.agentId, calls);
  const timing = calls.get(transcript.callId) ?? begun();
  calls.set(transcript.callId, timing);
  timing.holders += 1;

  return timing;
}

function leftTiming(transcript: TimedTranscript, timing: HoldTiming): void {
  timing.holders -= 1;
  const calls = holdsTimed.get(transcript.agentId);

  if (timing.holders > 0 || calls?.get(transcript.callId) !== timing) return;
  calls.delete(transcript.callId);

  if (calls.size === 0) holdsTimed.delete(transcript.agentId);
}

function endHoldSpan(
  name: typeof PANEL_SPAN.TRANSCRIPT_FIRST_PAINT | typeof PANEL_SPAN.TRANSCRIPT_CAUGHT_UP,
  timing: HoldTiming,
  messages: readonly AgentTranscriptMessage[],
): void {
  recordPanelSpan({
    name,
    startedAt: timing.startedAt,
    endedAt: Date.now(),
    attributes: () => ({
      [TRANSCRIPT_PATH_ATTRIBUTE]: TRANSCRIPT_PATH,
      [PANEL_SPAN_ATTRIBUTE.MESSAGE_COUNT]: messages.length,
      [PANEL_SPAN_ATTRIBUTE.HELD_BYTES]: jsonBytes(messages),
      [PANEL_SPAN_ATTRIBUTE.CACHE_HIT]: timing.held ? 1 : 0,
    }),
  });
}

function useKeyed<Entry, Value>(
  list: readonly Entry[] | undefined,
  entryOf: (entry: Entry) => readonly [string, Value],
): ReadonlyMap<string, Value> {
  const latest = useRef(entryOf);
  latest.current = entryOf;

  return useMemo(() => new Map((list ?? []).map((entry) => latest.current(entry))), [list]);
}

export function useAgentTranscript(input: {
  transcript: AgentTranscriptKey;
  shown: boolean;
  reads?: boolean | undefined;
  timesOpen?: SurfaceKind | undefined;
  onStatus?: ((agentId: string, run: AgentRun) => void) | undefined;
}): AgentTranscriptControl {
  const { transcript, shown, timesOpen, onStatus } = input;
  const keptReads = useShownWhileKept(shown);
  const reads = input.reads ?? keptReads;

  const { held: read, retry } = useTransportLiveRead(
    transcriptQuery(transcript, reads ? {} : { rests: true }),
  );

  const held = heldValue(read);
  const turns = useTurnsTranscript(transcript, reads);
  const { drawing } = turns;

  const drawingNow = useRef(drawing);
  drawingNow.current = drawing;
  const ownKept = shown && transcript.callId === undefined;
  const keptHead = useKeptHead(transcript.agentId, ownKept, drawing.newest);
  const word: TranscriptWord | undefined = ownKept ? (keptHead ?? held?.word) : held?.word;
  const latest = useRef({ onStatus });
  latest.current = { onStatus };

  const timing = useRef<HoldTiming | undefined>(undefined);

  const { agentId, callId } = transcript;
  useEffect(() => {
    if (!shown) return;
    const key = callId === undefined ? { agentId } : { agentId, callId };

    const timed = joinedTiming(key, () => {
      const drawn = drawingNow.current;

      return {
        startedAt: Date.now(),
        held: drawn.some,
        opening:
          timesOpen === undefined
            ? undefined
            : beginSurfaceOpen(
                {
                  family: SURFACE_FAMILY.TRANSCRIPTS,
                  kind: timesOpen,
                  switched: true,
                  heldSome: drawn.some,
                  heldNewest: drawn.newest,
                },
                agentId,
              ),
        painted: false,
        caughtUp: false,
        openDrawn: false,
        holders: 0,
      };
    });

    timing.current = timed;

    return () => {
      leftTiming(key, timed);

      if (timing.current === timed) timing.current = undefined;
    };
  }, [shown, agentId, callId, timesOpen]);

  const caughtUp = word !== undefined && drawing.newest;
  const messages = turns.messages ?? NO_MESSAGES;

  useEffect(() => {
    const timed = timing.current;

    if (timed === undefined || !(drawing.some || caughtUp)) return;

    if (!timed.painted) {
      timed.painted = true;
      endHoldSpan(PANEL_SPAN.TRANSCRIPT_FIRST_PAINT, timed, messages);
    }

    if (caughtUp && !timed.caughtUp) {
      timed.caughtUp = true;
      endHoldSpan(PANEL_SPAN.TRANSCRIPT_CAUGHT_UP, timed, messages);
    }
  }, [drawing.some, caughtUp, messages, shown]);

  useEffect(() => {
    const timed = timing.current;

    if (timed?.opening === undefined || timed.openDrawn || !drawing.newest) return;
    timed.openDrawn = true;
    endSurfaceOpen(timed.opening, messages.length);
  }, [drawing.newest, messages, shown, agentId, callId, timesOpen]);

  useEffect(() => {
    if (shown && word !== undefined) latest.current.onStatus?.(agentId, word);
  }, [shown, word, agentId]);

  const turnsFailed = turns.failed;
  const retryTurns = turns.retry;

  const onRetry = useCallback(() => {
    if (turnsFailed) void retryTurns();
    void retry();
  }, [retry, turnsFailed, retryTurns]);

  const subagentTitles = useKeyed(
    word?.subagentTitles,
    (titled) => [titled.callId, titled.title] as const,
  );

  const delegations = useKeyed(
    word?.delegations,
    (started) => [started.callId, started.startedAt] as const,
  );

  const subagents = useKeyed(word?.subagents, (standing) => [standing.callId, standing] as const);
  const reactions = useMemo(() => messageReactionsOf(word?.reactions), [word?.reactions]);
  const pages = Number(turns.messages !== undefined);
  const neverRead = read.standing === HELD_STANDING.NEVER_FAILED;
  const failed = held?.failure !== undefined || neverRead || turnsFailed;

  const writing = word === undefined || (agentAtWork(word.status) && !bootHolds(word.boot?.phase));

  return {
    messages,
    failure: word?.failureReason,
    hostLost: word?.hostLost,
    hostAsleep: word?.hostAsleep,
    usage: word?.usage,
    payer: word?.payer,
    payerSubscriptionId: word?.payerSubscriptionId,
    switchReach: word?.switchReach,
    context: word?.context,
    runStartedAt: word?.runStartedAt,
    pageStatus: word?.status,
    statusKept: word !== undefined && pages === 0,
    caughtUp,
    hasOlder: turns.hasOlder,
    loadingOlder: turns.loadingOlder,
    olderFailed: turns.olderFailed,
    olderFailedWith: turns.olderFailedWith,
    loadOlder: turns.loadOlder,
    pages,
    pageTitle: word?.title ?? undefined,
    subagentTitles,
    delegations,
    subagents,
    calls: word?.calls ?? NO_CALLS,
    reactions,
    queue: word?.queue,
    sending: held?.sending ?? NO_SENDING,
    boot: word?.boot,
    launchStopped:
      word?.status === AGENT_STATUS.FAILED && word.launch !== AGENT_LAUNCH.WAITING
        ? word.launch
        : undefined,
    launchUnstarted: word?.status === AGENT_STATUS.FAILED ? word.launchUnstarted : undefined,
    reading: !failed && messages.length === 0 && writing,
    failed,
    failedWith: held?.failure ?? (neverRead ? read.cause : undefined),
    onRetry,
  };
}
