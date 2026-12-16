import { type AgentBoot, bootHolds } from "@repo/features/agent-boot";
import type { AgentQueue } from "@repo/features/agent-queue-wire";
import { agentAtWork } from "@repo/features/agent-status";
import type { TranscriptHead } from "@repo/features/agent-transcript-live";
import type { SendingMessage } from "@repo/features/agent-view";
import {
  type AgentTranscriptKey,
  type AgentTranscriptOlderAnswer,
  type AgentTranscriptOlderParams,
  agentTranscriptOlderParamsSchema,
  TRANSCRIPT_KIND,
} from "@repo/features/agent-view";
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
import { OLDER_READ, olderAskedHere, olderAskHeldOff } from "@repo/features/older-reads";
import { SURFACE_FAMILY, type SurfaceKind } from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppTranscript,
  type AppTranscriptGap,
  type AppTranscriptNewestRead,
  type AppTranscriptRead,
  OWN_TRANSCRIPT,
} from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { WINDOW_READ } from "@repo/host/read-window";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { useShownWhileKept } from "../kept-pool.js";
import {
  poolTurnsRetryMutation,
  transcriptQuery,
  transcriptRetryMutation,
  useHeld,
} from "../live-reads.js";
import {
  jsonBytes,
  LIVE_SEAL_ERROR_ATTRIBUTE,
  PANEL_SPAN,
  PANEL_SPAN_ATTRIBUTE,
  type PanelSpanAttributes,
  recordPanelSpan,
  TRANSCRIPT_PATH,
  TRANSCRIPT_PATH_ATTRIBUTE,
  type TranscriptPath,
} from "../panel-spans.js";
import { usePoolRows, usePoolTurnsRows } from "../pool-rows.js";
import { beginSurfaceOpen, endSurfaceOpen, type SurfaceOpening } from "../surface-open-span.js";
import { selectSyncApplied, useAppStateSlice } from "../use-app-state.js";
import type { AgentRun } from "./agent-model.js";
import { type MessageReactions, messageReactionsOf } from "./message-reactions.js";

export type TranscriptOlderReader = (
  params: AgentTranscriptOlderParams,
) => Promise<AgentTranscriptOlderAnswer>;

const windowTranscriptOlder: TranscriptOlderReader = (params) =>
  askAct(ACT_KIND.AGENTS_TRANSCRIPT_OLDER, params);

const isOlderParams = Schema.is(agentTranscriptOlderParamsSchema);

function olderKeyOf(transcript: AgentTranscriptKey) {
  return [
    ACT_KIND.AGENTS_TRANSCRIPT_OLDER,
    transcript.agentId,
    transcript.callId ?? OWN_TRANSCRIPT,
  ];
}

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
  loadOlder: () => void;
  gaps: readonly AppTranscriptGap[];
  readGap: (gap: AppTranscriptGap) => Promise<AgentTranscriptOlderAnswer>;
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

const SELECT_TRANSCRIPTS_APPLIED = selectSyncApplied(SYNC_FAMILY.TRANSCRIPTS.switch);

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

interface Drawing {
  readonly some: boolean;
  readonly newest: boolean;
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
  const window = usePoolTurnsRows(drawn ? transcript : undefined);
  const turns = window.status === WINDOW_READ.ROWS ? window.rows : undefined;

  const messages = useMemo(
    () => (turns === undefined ? undefined : messagesOfTurns(turns)),
    [turns],
  );

  const olderRead = useMutation(actMutation(ACT_KIND.POOL_TURNS_OLDER));
  const { mutate: readOlder, isPending, isError } = olderRead;
  const { mutate: retryRows } = useMutation(poolTurnsRetryMutation());
  const { agentId, callId } = transcript;
  const [doneOn, setDoneOn] = useState<readonly PooledTurn[] | undefined>(undefined);
  const more = turns === undefined || doneOn !== turns;

  const retry = useCallback(
    () => retryRows(callId === undefined ? { agentId } : { agentId, call: callId }),
    [retryRows, agentId, callId],
  );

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
    loadOlder,
  };
}

const NO_GAPS: readonly AppTranscriptGap[] = [];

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

interface HoldDrawn {
  readonly path: TranscriptPath;
  readonly messages: readonly AgentTranscriptMessage[];
  readonly measured: AppTranscript | readonly AgentTranscriptMessage[];
  readonly read: AppTranscriptRead | undefined;
}

function heldDrawn(held: AppTranscript | undefined): HoldDrawn | undefined {
  if (held === undefined) return undefined;

  return { path: TRANSCRIPT_PATH.HELD, messages: held.messages, measured: held, read: held.read };
}

function turnsDrawn(messages: readonly AgentTranscriptMessage[] | undefined): HoldDrawn {
  const drawn = messages ?? NO_MESSAGES;

  return { path: TRANSCRIPT_PATH.SYNC, messages: drawn, measured: drawn, read: undefined };
}

function liveSpent(
  newest: AppTranscriptNewestRead,
  followedAt: number,
  startedAt: number,
): PanelSpanAttributes {
  const { liveSealedAt, liveRowsAt, liveSealAttempts, liveSealError } = newest;

  if (liveSealedAt === undefined || liveSealedAt < startedAt) return {};

  return {
    [PANEL_SPAN_ATTRIBUTE.LIVE_SEAL]: liveSealedAt - followedAt,
    ...(liveRowsAt === undefined
      ? undefined
      : { [PANEL_SPAN_ATTRIBUTE.LIVE_ROWS]: Math.max(0, liveRowsAt - liveSealedAt) }),
    ...(liveSealAttempts === undefined
      ? undefined
      : { [PANEL_SPAN_ATTRIBUTE.LIVE_SEAL_ATTEMPTS]: liveSealAttempts }),
    ...(liveSealError === undefined ? undefined : { [LIVE_SEAL_ERROR_ATTRIBUTE]: liveSealError }),
  };
}

function readSpent(
  read: AppTranscriptRead | undefined,
  startedAt: number,
  endedAt: number,
): PanelSpanAttributes {
  if (read === undefined || read.askedAt < startedAt) return {};
  const newest = read.newest;

  return {
    [PANEL_SPAN_ATTRIBUTE.HOST_WAIT]: read.askedAt - startedAt,
    [PANEL_SPAN_ATTRIBUTE.REQUEST]: read.answeredAt - read.askedAt,
    [PANEL_SPAN_ATTRIBUTE.LAY]: read.laidAt - read.answeredAt,
    [PANEL_SPAN_ATTRIBUTE.WINDOW]: endedAt - read.laidAt,
    ...(read.stalledMs === undefined
      ? undefined
      : { [PANEL_SPAN_ATTRIBUTE.HOST_STALL]: read.stalledMs }),
    ...(newest === undefined || newest.askedAt < startedAt
      ? undefined
      : {
          [PANEL_SPAN_ATTRIBUTE.NEWEST]: newest.answeredAt - newest.askedAt,
          [PANEL_SPAN_ATTRIBUTE.FIRST_ROWS]: (newest.pastAskedAt ?? read.askedAt) - newest.laidAt,
          ...liveSpent(newest, read.followedAt, startedAt),
        }),
  };
}

function endHoldSpan(
  name: typeof PANEL_SPAN.TRANSCRIPT_FIRST_PAINT | typeof PANEL_SPAN.TRANSCRIPT_CAUGHT_UP,
  timing: HoldTiming,
  drawn: HoldDrawn,
): void {
  const endedAt = Date.now();

  recordPanelSpan({
    name,
    startedAt: timing.startedAt,
    endedAt,
    attributes: () => ({
      [TRANSCRIPT_PATH_ATTRIBUTE]: drawn.path,
      [PANEL_SPAN_ATTRIBUTE.MESSAGE_COUNT]: drawn.messages.length,
      [PANEL_SPAN_ATTRIBUTE.HELD_BYTES]: jsonBytes(drawn.measured),
      [PANEL_SPAN_ATTRIBUTE.CACHE_HIT]: timing.held ? 1 : 0,
      ...readSpent(drawn.read, timing.startedAt, endedAt),
    }),
  });
}

function drawsSome(held: AppTranscript | undefined): held is AppTranscript {
  return held !== undefined && (held.pages > 0 || held.messages.length > 0);
}

function drawsNewest(held: AppTranscript | undefined): held is AppTranscript {
  return held?.word?.caughtUp === true;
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
  older?: TranscriptOlderReader | undefined;
  onStatus?: ((agentId: string, run: AgentRun) => void) | undefined;
}): AgentTranscriptControl {
  const { transcript, shown, timesOpen, onStatus } = input;
  const keptReads = useShownWhileKept(shown);
  const reads = input.reads ?? keptReads;
  const read = useHeld({ ...transcriptQuery(transcript), enabled: reads });
  const held = heldValue(read);
  const applied = useAppStateSlice(SELECT_TRANSCRIPTS_APPLIED) === true;
  const fromDevice = applied;
  const turns = useTurnsTranscript(transcript, reads && fromDevice);

  const drawing: Drawing = fromDevice
    ? turns.drawing
    : { some: drawsSome(held), newest: drawsNewest(held) };

  const drawingNow = useRef(drawing);
  drawingNow.current = drawing;
  const { mutate: retry } = useMutation(transcriptRetryMutation());
  const ownKept = shown && fromDevice && transcript.callId === undefined;
  const keptHead = useKeptHead(transcript.agentId, ownKept, turns.drawing.newest);
  const word: TranscriptWord | undefined = ownKept ? (keptHead ?? held?.word) : held?.word;
  const older = input.older ?? windowTranscriptOlder;
  const latest = useRef({ onStatus, older });
  latest.current = { onStatus, older };

  const olderRead = useMutation({
    mutationKey: olderKeyOf(transcript),
    mutationFn: (params: AgentTranscriptOlderParams) => latest.current.older(params),
  });

  const queryClient = useQueryClient();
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
                  switched: fromDevice,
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
  }, [shown, agentId, callId, timesOpen, fromDevice]);

  const caughtUp = fromDevice
    ? word !== undefined && turns.drawing.newest
    : (word?.caughtUp ?? false);

  useEffect(() => {
    const timed = timing.current;

    if (timed === undefined || !(drawing.some || caughtUp)) return;
    const drawn = fromDevice ? turnsDrawn(turns.messages) : heldDrawn(held);

    if (drawn === undefined) return;

    if (!timed.painted) {
      timed.painted = true;
      endHoldSpan(PANEL_SPAN.TRANSCRIPT_FIRST_PAINT, timed, drawn);
    }

    if (caughtUp && !timed.caughtUp) {
      timed.caughtUp = true;
      endHoldSpan(PANEL_SPAN.TRANSCRIPT_CAUGHT_UP, timed, drawn);
    }
  }, [drawing.some, caughtUp, fromDevice, turns.messages, held, shown]);

  useEffect(() => {
    const timed = timing.current;

    if (timed?.opening === undefined || timed.openDrawn || !drawing.newest) return;
    timed.openDrawn = true;
    endSurfaceOpen(timed.opening, (fromDevice ? turns.messages : held?.messages)?.length ?? 0);
  }, [drawing.newest, fromDevice, turns.messages, held, shown, agentId, callId, timesOpen]);

  useEffect(() => {
    if (shown && word !== undefined) latest.current.onStatus?.(agentId, word);
  }, [shown, word, agentId]);

  const before = held?.before;

  const standing = olderAskedHere(
    {
      pending: olderRead.isPending,
      threw: olderRead.isError,
      answer: olderRead.data,
      of: olderRead.variables,
    },
    before === undefined ? undefined : { ...transcript, before },
  );

  const loadingOlder = standing === OLDER_READ.READING;
  const olderFailed = standing === OLDER_READ.FAILED;
  const { mutate: askOlder } = olderRead;

  const loadOlder = useCallback(() => {
    if (before === undefined || olderAskHeldOff(standing, true)) return;

    const out = queryClient.isMutating({
      mutationKey: olderKeyOf(transcript),
      exact: true,
      predicate: (mutation) => {
        const variables = mutation.state.variables;

        return isOlderParams(variables) && variables.before === before;
      },
    });

    if (out === 0) askOlder({ ...transcript, before });
  }, [askOlder, queryClient, transcript, before, standing]);

  const readGap = useCallback(
    (gap: AppTranscriptGap) => latest.current.older({ ...transcript, before: gap.before }),
    [transcript],
  );

  const { agentId: retriedAgent, callId: retriedCall } = transcript;

  const turnsFailed = fromDevice && turns.failed;
  const retryTurns = turns.retry;

  const onRetry = useCallback(() => {
    const kind = TRANSCRIPT_KIND.AGENT;

    if (turnsFailed) retryTurns();
    retry(
      retriedCall === undefined
        ? { kind, agentId: retriedAgent }
        : { kind, agentId: retriedAgent, callId: retriedCall },
    );
  }, [retry, retriedAgent, retriedCall, turnsFailed, retryTurns]);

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
  const messages = (fromDevice ? turns.messages : held?.messages) ?? NO_MESSAGES;
  const pages = fromDevice ? Number(turns.messages !== undefined) : (held?.pages ?? 0);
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
    hasOlder: fromDevice ? turns.hasOlder : before !== undefined,
    loadingOlder: fromDevice ? turns.loadingOlder : loadingOlder,
    olderFailed: fromDevice ? turns.olderFailed : olderFailed,
    loadOlder: fromDevice ? turns.loadOlder : loadOlder,
    gaps: fromDevice ? NO_GAPS : (held?.gaps ?? NO_GAPS),
    readGap,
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
