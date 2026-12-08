import { type AgentBoot, bootHolds } from "@repo/features/agent-boot";
import type { AgentQueue } from "@repo/features/agent-queue-wire";
import { agentAtWork } from "@repo/features/agent-status";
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
} from "@repo/features/agent-wire";
import type { DeviceLaunchStep, DeviceLaunchUnstarted } from "@repo/features/device-agent-wire";
import { OLDER_READ, olderAskedHere, olderAskHeldOff } from "@repo/features/older-reads";
import { SURFACE_FAMILY, SURFACE_PLACEHOLDER, type SurfaceKind } from "@repo/features/surface-open";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppTranscript,
  type AppTranscriptGap,
  type AppTranscriptRead,
  OWN_TRANSCRIPT,
} from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { askAct } from "../act.js";
import { transcriptQuery, transcriptRetryMutation, useHeld } from "../live-reads.js";
import {
  jsonBytes,
  PANEL_SPAN,
  PANEL_SPAN_ATTRIBUTE,
  type PanelSpanAttribute,
  recordPanelSpan,
} from "../panel-spans.js";
import { beginSurfaceOpen, endSurfaceOpen, type SurfaceOpening } from "../surface-open-span.js";
import type { AgentRun } from "./agent-model.js";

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

function readSpent(
  read: AppTranscriptRead | undefined,
  startedAt: number,
  endedAt: number,
): Partial<Record<PanelSpanAttribute, number>> {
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
        }),
  };
}

function endHoldSpan(
  name: typeof PANEL_SPAN.TRANSCRIPT_FIRST_PAINT | typeof PANEL_SPAN.TRANSCRIPT_CAUGHT_UP,
  timing: HoldTiming,
  held: AppTranscript,
): void {
  const endedAt = Date.now();

  recordPanelSpan({
    name,
    startedAt: timing.startedAt,
    endedAt,
    attributes: () => ({
      [PANEL_SPAN_ATTRIBUTE.MESSAGE_COUNT]: held.messages.length,
      [PANEL_SPAN_ATTRIBUTE.HELD_BYTES]: jsonBytes(held),
      [PANEL_SPAN_ATTRIBUTE.CACHE_HIT]: timing.held ? 1 : 0,
      ...readSpent(held.read, timing.startedAt, endedAt),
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
  timesOpen?: SurfaceKind | undefined;
  older?: TranscriptOlderReader | undefined;
  onStatus?: ((agentId: string, run: AgentRun) => void) | undefined;
}): AgentTranscriptControl {
  const { transcript, shown, timesOpen, onStatus } = input;
  const read = useHeld({ ...transcriptQuery(transcript), enabled: shown });
  const held = heldValue(read);
  const { mutate: retry } = useMutation(transcriptRetryMutation());
  const word = held?.word;
  const older = input.older ?? windowTranscriptOlder;
  const latest = useRef({ onStatus, older });
  latest.current = { onStatus, older };

  const olderRead = useMutation({
    mutationKey: olderKeyOf(transcript),
    mutationFn: (params: AgentTranscriptOlderParams) => latest.current.older(params),
  });

  const queryClient = useQueryClient();
  const timing = useRef<HoldTiming | undefined>(undefined);
  const heldNow = useRef(held);
  heldNow.current = held;

  const { agentId, callId } = transcript;
  useEffect(() => {
    if (!shown) return;
    const key = callId === undefined ? { agentId } : { agentId, callId };

    const timed = joinedTiming(key, () => {
      const standing = heldNow.current;

      return {
        startedAt: Date.now(),
        held: drawsSome(standing),
        opening:
          timesOpen === undefined
            ? undefined
            : beginSurfaceOpen(
                {
                  family: SURFACE_FAMILY.TRANSCRIPTS,
                  kind: timesOpen,
                  switched: false,
                  heldSome: drawsSome(standing),
                  heldNewest: drawsNewest(standing),
                  placeholder: drawsSome(standing)
                    ? SURFACE_PLACEHOLDER.NONE
                    : SURFACE_PLACEHOLDER.BLANK,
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

  useEffect(() => {
    const timed = timing.current;

    if (timed === undefined || !drawsSome(held)) return;

    if (!timed.painted) {
      timed.painted = true;
      endHoldSpan(PANEL_SPAN.TRANSCRIPT_FIRST_PAINT, timed, held);
    }

    if (drawsNewest(held) && !timed.caughtUp) {
      timed.caughtUp = true;
      endHoldSpan(PANEL_SPAN.TRANSCRIPT_CAUGHT_UP, timed, held);
    }
  }, [held, shown]);

  useEffect(() => {
    const timed = timing.current;

    if (timed?.opening === undefined || timed.openDrawn || !drawsNewest(held)) return;
    timed.openDrawn = true;
    endSurfaceOpen(timed.opening, held.messages.length);
  }, [held, shown, agentId, callId, timesOpen]);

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

  const onRetry = useCallback(() => {
    const kind = TRANSCRIPT_KIND.AGENT;
    retry(
      retriedCall === undefined
        ? { kind, agentId: retriedAgent }
        : { kind, agentId: retriedAgent, callId: retriedCall },
    );
  }, [retry, retriedAgent, retriedCall]);

  const subagentTitles = useKeyed(
    word?.subagentTitles,
    (titled) => [titled.callId, titled.title] as const,
  );

  const delegations = useKeyed(
    word?.delegations,
    (started) => [started.callId, started.startedAt] as const,
  );

  const subagents = useKeyed(word?.subagents, (standing) => [standing.callId, standing] as const);
  const messages = held?.messages ?? NO_MESSAGES;
  const neverRead = read.standing === HELD_STANDING.NEVER_FAILED;
  const failed = held?.failure !== undefined || neverRead;

  const writing = word === undefined || (agentAtWork(word.status) && !bootHolds(word.boot?.phase));

  return {
    messages,
    failure: word?.failureReason,
    hostLost: word?.hostLost,
    usage: word?.usage,
    payer: word?.payer,
    payerSubscriptionId: word?.payerSubscriptionId,
    switchReach: word?.switchReach,
    context: word?.context,
    runStartedAt: word?.runStartedAt,
    pageStatus: word?.status,
    statusKept: word !== undefined && held?.pages === 0,
    caughtUp: word?.caughtUp ?? false,
    hasOlder: before !== undefined,
    loadingOlder,
    olderFailed,
    loadOlder,
    gaps: held?.gaps ?? NO_GAPS,
    readGap,
    pages: held?.pages ?? 0,
    pageTitle: word?.title ?? undefined,
    subagentTitles,
    delegations,
    subagents,
    calls: word?.calls ?? NO_CALLS,
    queue: word?.queue,
    sending: held?.sending ?? NO_SENDING,
    boot: word?.boot,
    launchStopped:
      word?.status === AGENT_STATUS.FAILED && word.launch !== AGENT_LAUNCH.WAITING
        ? word.launch
        : undefined,
    launchUnstarted: word?.status === AGENT_STATUS.FAILED ? word.launchUnstarted : undefined,
    reading: shown && !failed && messages.length === 0 && writing,
    failed,
    failedWith: held?.failure ?? (neverRead ? read.cause : undefined),
    onRetry,
  };
}
