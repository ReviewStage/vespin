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
  type AgentTranscriptMessage,
  type AgentUsage,
} from "@repo/features/agent-wire";
import type { DeviceLaunchStep, DeviceLaunchUnstarted } from "@repo/features/device-agent-wire";
import { OLDER_READ, olderAnswerStanding, olderAskHeldOff } from "@repo/features/older-reads";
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
import type { AgentRun } from "./agent-model.js";

/**
 * use-agent-transcript.ts -- one agent's transcript, or one of its workers', as its tab draws it, from the read the host holds of it on app state.
 *
 * The tab holds its transcript while it is shown (`live-reads.ts`), and the
 * host follows it and lays every page on app state as it is read
 * (`LIVE_READ.TRANSCRIPT`), the messages that moved crossing alone, so
 * nothing here follows a cursor or keeps a loop. A transcript the host
 * still holds, as one a tab showed lately, draws in the tab's first frame,
 * before anything is read, and so does one the device kept from a launch
 * before, until the service's newest page replaces it. Older pages are read one at a time as the reader
 * asks for them (`loadOlder`, `agents.transcriptOlder`), each laid before
 * the messages held by the host while they still begin where it was asked.
 * The host's word on the agent is the last page's: its status, with why
 * where its turn failed, which the tab's end line says, what its model's
 * context holds, which the box's ring draws, and when its run and each
 * worker it waits on began, which the working line and a subagent's row
 * count from. A transcript that could not be read says so, with Try again,
 * which reads it anew; the messages held stand meanwhile, and one that never answered and holds nothing
 * offers it in the log's place. Each hold is
 * timed to its first page drawn and to the page that caught it up
 * (`panel-spans.ts`), each told whether the transcript already stood as the
 * hold was taken, which draws with no round trip, and, where a page the host
 * read during the hold ended it, where its time went: waiting on the host,
 * the service, the host's lay, and the window, with the longest the host's
 * process stood still meanwhile.
 */

/** How the page below the oldest message held is read and laid: the transcript and where to read below, answered with whether it landed. */
export type TranscriptOlderReader = (
  params: AgentTranscriptOlderParams,
) => Promise<AgentTranscriptOlderAnswer>;

/** The window's own older read, through the act door. */
const windowTranscriptOlder: TranscriptOlderReader = (params) =>
  askAct(ACT_KIND.AGENTS_TRANSCRIPT_OLDER, params);

/** Whether a mutation's variables are an older read's, as the mutation cache holds them unknown. */
const isOlderParams = Schema.is(agentTranscriptOlderParamsSchema);

/** The key of a transcript's older reads: the act, then the agent and the worker's call or the agent's own. */
function olderKeyOf(transcript: AgentTranscriptKey) {
  return [
    ACT_KIND.AGENTS_TRANSCRIPT_OLDER,
    transcript.agentId,
    transcript.callId ?? OWN_TRANSCRIPT,
  ];
}

/** Whether two keys name the same transcript. */
function sameTranscript(one: AgentTranscriptKey, other: AgentTranscriptKey): boolean {
  return one.agentId === other.agentId && one.callId === other.callId;
}

/** What the tab draws of the transcript. */
export interface AgentTranscriptControl {
  messages: readonly AgentTranscriptMessage[];
  /** Why the agent's newest turn failed, as the last page said; nothing while it did not. */
  failure: AgentFailure | undefined;
  /** The host a failed agent's run was lost with, as the last page said; nothing for any other failure. */
  hostLost: { readonly host: string } | undefined;
  /** What the agent has cost over every turn it settled, its workers' included, as the last page said; nothing before one settled. */
  usage: AgentUsage | undefined;
  /** Who pays for the agent, as the last page said; nothing on a worker's, and for an agent from before payers. */
  payer: AgentPayer | undefined;
  /** The starter's subscription a plan payer runs the agent on, as the last page said; nothing where it named none. */
  payerSubscriptionId: string | undefined;
  /** What the agent's model's context holds as its newest step left it, as the last page said; nothing before a step ended, and on a worker's. */
  context: AgentContext | undefined;
  /** When the run under way began, as the last page said; nothing where it did not, which is where a worker's tab counts from. */
  runStartedAt: number | undefined;
  /** Where the agent, or the worker, stood as the last page said; nothing before one landed. */
  pageStatus: AgentStatus | undefined;
  /** Whether `pageStatus` is the one a launch before kept, which says how the agent stood then, not now, until this session's first page replaces it. */
  statusKept: boolean;
  /** Whether the last page read came back short, so every message written by then past the oldest held is read. */
  caughtUp: boolean;
  /** Whether messages older than the oldest held stand, which `loadOlder` reads. */
  hasOlder: boolean;
  /** Whether an older page is being read. */
  loadingOlder: boolean;
  /** Whether the last older read did not answer, until the next is asked for. */
  olderFailed: boolean;
  /** Reads the page older than the oldest message held and has it laid before them; nothing while one is out or none stands. */
  loadOlder: () => void;
  /** The runs of messages not read between those held, newest first, each laid where it stands as the reader reaches it (`readGap`). */
  gaps: readonly AppTranscriptGap[];
  /** Reads a gap's next page, below where it is read, and has it laid inside the gap. */
  readGap: (gap: AppTranscriptGap) => Promise<AgentTranscriptOlderAnswer>;
  /** How many pages have been read, which an ask counts from to know a page landed after it. */
  pages: number;
  /** What the agent, or the worker, is titled as the last page said; nothing before one landed or a title did. */
  pageTitle: string | undefined;
  /** The title of each of the agent's workers that has one, by the call that started it, as the last page said; none on a worker's. */
  subagentTitles: ReadonlyMap<string, string>;
  /** When each worker the agent's newest turn still waits on began, by the call that started it, as the last page said; none on a worker's. */
  delegations: ReadonlyMap<string, number>;
  /** Where each of the agent's workers stands, by the call that started it, as its own session reads and the last page said; none on a worker's, and from a service older than it. */
  subagents: ReadonlyMap<string, AgentSubagentStanding>;
  /** The voice calls standing on the agent, oldest first, as the last page said; none while none stands, and on a worker's. */
  calls: readonly AgentStandingCall[];
  /** The messages queued behind the agent's turn and the queue's pause, as the last page said; none while none is queued, and on a worker's. */
  queue: AgentQueue | undefined;
  /** The member's messages on their way and those the service refused, as the host draws them until each one's row lands; none while none is, and on a worker's. */
  sending: readonly SendingMessage[];
  /** The agent's first launch while it stands, as the last page said: its machine booting, its setup scripts running, its first message going, or the boot failed; none once its first turn settled, and on a worker's. */
  boot: AgentBoot | undefined;
  /** Where the launch of a failed local agent its host settled unstarted stopped, as the last page said; nothing for any other failure. */
  launchStopped: DeviceLaunchStep | undefined;
  /** Why that launch never started, where its host said a reason beyond the step, as the last page said; nothing for any other launch. */
  launchUnstarted: DeviceLaunchUnstarted | undefined;
  /** Whether a read is out, with nothing held yet to draw. */
  reading: boolean;
  /** Whether the transcript could not be read, so the tab offers to try again. */
  failed: boolean;
  /** What the read that did not answer failed with, for the tab to report: the page saying so, with what failed beneath it; nothing while none failed. */
  failedWith: unknown;
  onRetry: () => void;
}

/** No messages, for a transcript not read yet. */
const NO_MESSAGES: readonly AgentTranscriptMessage[] = [];

/** No gap, as a transcript held unbroken stands. */
const NO_GAPS: readonly AppTranscriptGap[] = [];

/** No message on its way, as a transcript stands before the member sends one. */
const NO_SENDING: readonly SendingMessage[] = [];

/** No call stands on the agent. */
const NO_CALLS: readonly AgentStandingCall[] = [];

/**
 * One hold, as it is timed: when it was taken, whether rows already stood,
 * which of its two spans ended, and how many of the window's surfaces hold
 * the transcript under it.
 */
interface HoldTiming {
  readonly startedAt: number;
  readonly held: boolean;
  painted: boolean;
  caughtUp: boolean;
  holders: number;
}

/**
 * The holds this window is timing, by the transcript's agent and then the
 * call that started its worker, none for the agent's own: so two surfaces
 * showing one transcript at once, as an agent's tab and a replay of it,
 * time it once rather than each record the same wait.
 */
const holdsTimed = new Map<string, Map<string | undefined, HoldTiming>>();

/** Which transcript a hold times: its agent, and the call that started its worker where it is one. */
type TimedTranscript = Pick<AgentTranscriptKey, "agentId" | "callId">;

/** The timing standing for `transcript` in this window, joined; or `timing` begun for it. */
function joinedTiming(transcript: TimedTranscript, begun: () => HoldTiming): HoldTiming {
  const calls = holdsTimed.get(transcript.agentId) ?? new Map<string | undefined, HoldTiming>();
  holdsTimed.set(transcript.agentId, calls);
  const timing = calls.get(transcript.callId) ?? begun();
  calls.set(transcript.callId, timing);
  timing.holders += 1;

  return timing;
}

/** `timing` let go by one of its holders, and forgotten once none holds it. */
function leftTiming(transcript: TimedTranscript, timing: HoldTiming): void {
  timing.holders -= 1;
  const calls = holdsTimed.get(transcript.agentId);

  if (timing.holders > 0 || calls?.get(transcript.callId) !== timing) return;
  calls.delete(transcript.callId);

  if (calls.size === 0) holdsTimed.delete(transcript.agentId);
}

/**
 * Where the time of a span ending at `endedAt` went, as the host read the
 * page it ended on: waiting on the host, the service, the host's lay, and the
 * window; and where the hold's follow opened on a newest page before it, how
 * long that page took and how long the follow then waited before the first
 * page past it was asked; none where no read of the hold's laid it, as a
 * transcript that stood already, or one the live read's rows moved last.
 */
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

/** Ends one of a hold's spans now, measured by the messages held, the transcript that ended it, and how the host read it. */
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

/** Whether `held` draws anything: a page read this session, or the messages kept from a launch before, which draw before any page is read. */
function drawsSome(held: AppTranscript | undefined): held is AppTranscript {
  return held !== undefined && (held.pages > 0 || held.messages.length > 0);
}

/** A list the last page said, by the field each entry is keyed by, the very map while the list is the one it was built from. */
function useKeyed<Entry, Value>(
  list: readonly Entry[] | undefined,
  entryOf: (entry: Entry) => readonly [string, Value],
): ReadonlyMap<string, Value> {
  const latest = useRef(entryOf);
  latest.current = entryOf;

  // Note that the host keeps every part of a page that said nothing new, so a list read alike is the very list.
  return useMemo(() => new Map((list ?? []).map((entry) => latest.current(entry))), [list]);
}

export function useAgentTranscript(input: {
  /** Which transcript: the agent's own, or one of its workers' by the call that started it. */
  transcript: AgentTranscriptKey;
  /** Whether the tab is on screen: the panel open on it, on the Tasks tab. */
  shown: boolean;
  /** How an older page is read; the window's own where none is named. */
  older?: TranscriptOlderReader | undefined;
  /** A page said where a worker stands now, and since when, which no list holds; none for an agent, which the task list says. */
  onStatus?: ((agentId: string, run: AgentRun) => void) | undefined;
}): AgentTranscriptControl {
  const { transcript, shown, onStatus } = input;
  // Note that what the host holds is drawn whether shown or not, and held only while shown, so a tab kept behind another stands as it was.
  const read = useHeld({ ...transcriptQuery(transcript), enabled: shown });
  const held = heldValue(read);
  const { mutate: retry } = useMutation(transcriptRetryMutation());
  const word = held?.word;
  const older = input.older ?? windowTranscriptOlder;
  const latest = useRef({ onStatus, older });
  latest.current = { onStatus, older };

  // The older page asked for, as the mutation that asks it holds it: its transcript and where below.
  const olderRead = useMutation({
    mutationKey: olderKeyOf(transcript),
    mutationFn: (params: AgentTranscriptOlderParams) => latest.current.older(params),
  });

  const queryClient = useQueryClient();
  // The hold standing, as it is timed; none while the tab holds nothing.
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
        // Note that a hold whose transcript already stands is timed as such, so a span with no round trip in it is told apart.
        held: drawsSome(standing),
        painted: false,
        caughtUp: false,
        holders: 0,
      };
    });

    timing.current = timed;

    return () => {
      leftTiming(key, timed);

      if (timing.current === timed) timing.current = undefined;
    };
  }, [shown, agentId, callId]);

  // Note that a span ends once the transcript that ends it has been drawn,
  // since this runs after the commit that drew it, and never for a hold let
  // go before anything was drawn; the first paint is the messages kept from
  // a launch before, where the device kept them. The host says a transcript caught up
  // only while a follow stands on it and has read to its end, and lays one
  // let go as no longer caught up, so one held caught up as the hold is
  // taken, beside a follow another surface or window holds, is caught up at
  // its first paint.
  useEffect(() => {
    const timed = timing.current;

    if (timed === undefined || !drawsSome(held)) return;

    if (!timed.painted) {
      timed.painted = true;
      endHoldSpan(PANEL_SPAN.TRANSCRIPT_FIRST_PAINT, timed, held);
    }

    if (held.word?.caughtUp === true && !timed.caughtUp) {
      timed.caughtUp = true;
      endHoldSpan(PANEL_SPAN.TRANSCRIPT_CAUGHT_UP, timed, held);
    }
    // Note that a tab shown again over the very transcript it drew hidden is checked as it is shown, since nothing it holds moves to say so.
  }, [held, shown]);

  // A worker's tab hears where the worker stands from its own page, which no list holds.
  useEffect(() => {
    if (shown && word !== undefined) latest.current.onStatus?.(agentId, word);
  }, [shown, word, agentId]);

  const before = held?.before;
  // Note that only this transcript's ask, at the page the messages still begin at, stands for it: another tab's, or one a newer page passed, says nothing here.
  const asked = olderRead.variables;

  const askedHere =
    asked !== undefined && sameTranscript(asked, transcript) && asked.before === before;

  // Note that an older read that landed stays out until the page it laid arrives, so it is never asked for twice (`olderAnswerStanding`).
  const answer = olderRead.data;

  const standing = !askedHere
    ? undefined
    : olderRead.isPending
      ? OLDER_READ.READING
      : olderRead.isError
        ? OLDER_READ.FAILED
        : answer === undefined
          ? undefined
          : olderAnswerStanding(answer);

  const loadingOlder = standing === OLDER_READ.READING;
  const olderFailed = standing === OLDER_READ.FAILED;
  const { mutate: askOlder } = olderRead;

  // Note that the press is Try again's as well, which the tab offers once a read failed, so only a read out holds it off; an ask out is read off the mutation cache as well as off the drawn mutation, since a second press in the same tick comes before the mutation's notification has drawn it out, and another surface's ask of this transcript is shared.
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

  // Note that a gap is read through the same reader as an older page, which the host lays inside the gap it names (`withGapPage`).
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
  // Note that a read that never answered and failed has nothing to draw, so its Try again stands in the log's place; one that answered says its failure in its rows.
  const neverRead = read.standing === HELD_STANDING.NEVER_FAILED;
  const failed = held?.failure !== undefined || neverRead;

  // Note that an agent whose first launch still holds its first message has no line yet, so its page read empty is no read still out.
  const writing = word === undefined || (agentAtWork(word.status) && !bootHolds(word.boot?.phase));

  return {
    messages,
    failure: word?.failureReason,
    hostLost: word?.hostLost,
    usage: word?.usage,
    payer: word?.payer,
    payerSubscriptionId: word?.payerSubscriptionId,
    context: word?.context,
    runStartedAt: word?.runStartedAt,
    pageStatus: word?.status,
    statusKept: word !== undefined && held?.pages === 0,
    caughtUp: word?.caughtUp ?? false,
    hasOlder: before !== undefined,
    // Note that a read is out only while the messages still begin where it was asked, so a newer page that took their place ends it.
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
    // Note that the page's one launch word is read only once the agent failed, as where its start stopped, so a launch's steps never reach the working line.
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
