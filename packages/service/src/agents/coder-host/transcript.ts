import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type AgentBootRow, agentBootOf } from "@repo/database/models/agent-boot-store";
import {
  type Agent,
  type AgentDelegation,
  type AgentRouting,
  delegationStartsOf,
  delegationsOf,
  delegationTitlesOf,
  type LinePlace,
  type LineSent,
  latestTurnsOf,
  linePlacesOf,
  lineSendersOf,
  readAgentContext,
  readAgentHeaderOfConversation,
  readAgentRouting,
  readDelegation,
  untitledDelegationsSince,
} from "@repo/database/models/agent-store";
import { conversationUsageOf } from "@repo/database/models/conversation-usage";
import { latestDeviceAgentLaunch } from "@repo/database/models/device-agent-store";
import { devicesNamed } from "@repo/database/models/device-store";
import { childConversationId } from "@repo/database/models/ids";
import {
  type LatestTurn,
  listMessagesBefore,
  listMessagesPast,
  type MessageCursor,
  type MessageListRead,
  messageStandingNow,
  readMessageByClientId,
  type StoredMessageRecord,
  turnsBefore,
  turnsNamed,
} from "@repo/database/models/message-reads";
import type { ConversationTarget } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { type SyncTopic, TOPIC } from "@repo/database/sync/notification";
import { type AgentBoot, BOOT_PHASE, wireBootOf } from "@repo/features/agent-boot";
import type { AgentQueue } from "@repo/features/agent-queue-wire";
import { agentAtWork } from "@repo/features/agent-status";
import {
  AGENT_BOUNDS,
  AGENT_CURSOR_START,
  AGENT_DELEGATE_TOOL,
  AGENT_FAILURE,
  AGENT_LAUNCH,
  AGENT_MACHINE,
  AGENT_PAYER,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentContext,
  type AgentDelegationStart,
  type AgentFailure,
  type AgentLaunch,
  type AgentPayer,
  type AgentSender,
  type AgentStatus,
  type AgentSubagentStanding,
  type AgentSubagentTitle,
  type AgentSwitchReach,
  type AgentUsage,
  type HostAsleep,
  type TurnRecord,
} from "@repo/features/agent-wire";
import { DEVICE_LAUNCH_STEPS, type DeviceLaunchUnstarted } from "@repo/features/device-agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { turnRecordOf } from "@repo/features/turn-record";
import type { ToolSet } from "ai";
import { Clock, Duration, Effect, Option, Semaphore } from "effect";
import {
  isSettledToolPartState,
  isStoredToolPart,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  type StoredUIMessage,
  storedToolName,
  TURN_STATUS,
} from "../../core.js";
import { heldUntil } from "../../http/held-read.js";
import { withGeminiModels } from "../../providers/gemini-models.js";
import { ModelCatalog, type OfferedModel } from "../../providers/model-catalog.js";
import { runsOnHostVm } from "../machine/in-sandbox.js";
import { queueOnPage } from "./agent-queue-page.js";
import { macOffers, unconnectedProviders } from "./agent-runtime-choice.js";
import { CODER } from "./bounds.js";
import { agentContextOf, contextWindowOf } from "./context.js";
import {
  type AgentStanding,
  agentFailureOf,
  agentRunStartedAt,
  agentStatusOf,
  hostLostOf,
  launchStoppedOf,
  launchUnstartedOf,
  statusClockEdge,
  statusOfStanding,
} from "./status.js";
import { usageOfTotals } from "./usage.js";

const CURSOR_SEPARATOR = ":";

export function cursorOfWire(after: string): MessageCursor {
  const [seq, revision] = after.split(CURSOR_SEPARATOR);

  return { seq: Number(seq ?? 0), revision: Number(revision ?? 0) };
}

export function cursorToWire(cursor: MessageCursor): string {
  return `${cursor.seq}${CURSOR_SEPARATOR}${cursor.revision}`;
}

export const CURSOR_START: MessageCursor = cursorOfWire(AGENT_CURSOR_START);

export type TranscriptMessage = StoredUIMessage &
  TurnRecord & {
    readonly seq?: number;
    readonly startedAt?: number;
    readonly finishedAt?: number;
    readonly clientId?: string;
    readonly sentBy?: AgentSender;
    readonly sentAt?: number;
    readonly arrivedIn?: LinePlace;
  };

export interface TranscriptPage {
  readonly messages: readonly TranscriptMessage[];
  readonly cursor: MessageCursor;
  readonly status: AgentStatus;
  readonly runStartedAt?: number;
  readonly failureReason?: AgentFailure;
  readonly hostLost?: { readonly host: string };
  readonly hostAsleep?: HostAsleep;
  readonly usage?: AgentUsage;
  readonly payer?: AgentPayer;
  readonly payerSubscriptionId?: string;
  readonly context?: AgentContext;
  readonly delegations?: readonly AgentDelegationStart[];
  readonly subagentTitles?: readonly AgentSubagentTitle[];
  readonly subagents?: readonly AgentSubagentStanding[];
  readonly queue?: AgentQueue;
  readonly launch?: AgentLaunch;
  readonly boot?: AgentBoot;
  readonly launchUnstarted?: DeviceLaunchUnstarted;
  readonly switchReach?: AgentSwitchReach;
}

type TranscriptEffect<A, R = never> = Effect.Effect<A, StoreFailure, DatabaseServices | R>;

type NewestTurn = LatestTurn | undefined;

type OwnAgent = Pick<Agent, "id" | "machine" | "deviceId" | "sandboxProvider">;

export type ReadGate = <A, E, R>(read: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;

const UNGATED: ReadGate = (read) => read;

const PLAN_PAYERS_NAMED: ReadonlySet<AgentPayer> = new Set([
  AGENT_PAYER.CLAUDE_SUBSCRIPTION,
  AGENT_PAYER.CHATGPT_SUBSCRIPTION,
]);

type AgentStart = Pick<AgentStanding, "createdAt" | "blank">;

const bootOnPage = (row: AgentBootRow): AgentBoot => ({
  phase: wireBootOf(row.phase),
  since: row.phaseAt.getTime(),
  ...(row.failure === undefined ? undefined : { failure: row.failure }),
});

const hostAsleepOn = (deviceId: string | null | undefined): TranscriptEffect<HostAsleep> =>
  deviceId == null
    ? Effect.succeed({})
    : Effect.map(devicesNamed([deviceId]), (devices) => {
        const host = devices.get(deviceId)?.name;

        return host === undefined ? {} : { host };
      });

const statusNow = (target: ConversationTarget, { createdAt, blank }: AgentStart, own?: OwnAgent) =>
  Effect.gen(function* () {
    const { turns, booted } = yield* Effect.all(
      {
        turns: latestTurnsOf(target.userId, [target.conversationId]),
        booted:
          own === undefined ? Effect.succeed(Option.none<AgentBootRow>()) : agentBootOf(own.id),
      },
      { concurrency: CODER.READ_CONCURRENCY },
    );

    const now = yield* Clock.currentTimeMillis;
    const turn = turns.get(target.conversationId);
    const bootRow = Option.getOrUndefined(booted);
    const standing = { createdAt, now, blank, boot: bootRow?.phase };

    const status = statusOfStanding(
      { createdAt, blank: blank === true },
      { turn, ...standing },
      now,
    );

    const runStartedAt = agentRunStartedAt(turn, { createdAt });

    const failed =
      status === AGENT_STATUS.FAILED &&
      (turn !== undefined || bootRow?.phase !== BOOT_PHASE.FAILED);

    const lost = failed ? hostLostOf(turn) : undefined;
    const onHostVm = own !== undefined && runsOnHostVm(own);
    const hostLost = onHostVm ? undefined : lost;

    const hostAsleep =
      onHostVm && lost !== undefined ? yield* hostAsleepOn(own.deviceId) : undefined;

    const failureReason =
      hostAsleep !== undefined ? AGENT_FAILURE.SANDBOX : failed ? agentFailureOf(turn) : undefined;

    const graceEdge = statusClockEdge(turn, standing);
    const boot = bootRow === undefined ? undefined : bootOnPage(bootRow);

    return { status, runStartedAt, failureReason, hostLost, hostAsleep, turn, graceEdge, boot };
  });

const launchOf = (
  target: ConversationTarget,
  own: OwnAgent | undefined,
  turn: NewestTurn,
  status: AgentStatus,
): TranscriptEffect<AgentLaunch | undefined> => {
  if (own?.machine === AGENT_MACHINE.DEVICE && status === AGENT_STATUS.FAILED) {
    return Effect.succeed(launchStoppedOf(turn));
  }

  if (own?.machine !== AGENT_MACHINE.DEVICE || !agentAtWork(status)) {
    return Effect.succeed(undefined);
  }

  return Effect.map(latestDeviceAgentLaunch(target.userId, own.id), (newest) => {
    if (Option.isNone(newest)) return undefined;
    const { createdAt, claimed, step, settled, stopped } = newest.value;
    const opened = turn !== undefined && turn.queuedAt >= createdAt;

    if (settled || stopped || opened) return undefined;

    if (!claimed) return AGENT_LAUNCH.WAITING;

    return DEVICE_LAUNCH_STEPS.find((known) => known === step);
  });
};

const heldContextOf = (target: ConversationTarget, own: OwnAgent | undefined) =>
  own === undefined
    ? Effect.succeed(Option.none<HeldContext>())
    : readAgentContext(target.userId, own.id);

type HeldContext = Option.Option.Value<Effect.Success<ReturnType<typeof readAgentContext>>>;

const windowListed = (offered: readonly OfferedModel[], modelId: string) => {
  const model = offered.find((each) => each.id === modelId);

  return model?.contextWindow !== undefined || model?.contextWindows !== undefined;
};

const contextOf = (
  held: Option.Option<HeldContext>,
  routing: Option.Option<AgentRouting>,
  offered: readonly OfferedModel[],
) =>
  Option.isNone(held) || Option.isNone(routing) || !windowListed(offered, held.value.model)
    ? undefined
    : agentContextOf(
        held.value,
        contextWindowOf(offered, held.value.model, held.value.contextWindow),
        routing.value.runtime,
      );

interface JournalTurn {
  readonly startedAt: number;
  readonly record: TurnRecord;
}

const journalTurnsOf = (userId: string, records: readonly StoredMessageRecord[]) => {
  const journals = records.filter(
    (record) => record.message.role === MESSAGE_ROLE.ASSISTANT && !spokenOnCall(record.message),
  );

  const ids = new Set(journals.flatMap((record) => record.turnId ?? []));

  return Effect.map(
    turnsNamed(userId, [...ids]),
    (turns) =>
      new Map<string, JournalTurn>(
        turns.map((turn) => [
          turn.id,
          { startedAt: (turn.startedAt ?? turn.queuedAt).getTime(), record: turnRecordOf(turn) },
        ]),
      ),
  );
};

const SENDER_NAME = {
  APP: PRODUCT_NAME,
  FORMER_MEMBER: "Former member",
} as const;

function senderOf(sent: LineSent): AgentSender {
  switch (sent.kind) {
    case MESSAGE_SENDER.MEMBER:
      return sent.member === undefined
        ? { name: SENDER_NAME.FORMER_MEMBER, kind: AGENT_SENDER.FORMER }
        : { ...sent.member, kind: AGENT_SENDER.MEMBER };
    case MESSAGE_SENDER.APP:
      return { name: SENDER_NAME.APP, kind: AGENT_SENDER.APP };
    case MESSAGE_SENDER.AUTOMATION:
      return {
        name: sent.name,
        kind: AGENT_SENDER.AUTOMATION,
        ...(sent.automationId === undefined ? undefined : { automationId: sent.automationId }),
      };
    case MESSAGE_SENDER.GITHUB:
      return { name: sent.login, kind: AGENT_SENDER.GITHUB };
    case MESSAGE_SENDER.AGENT:
      return {
        name: sent.name,
        agent: true,
        ...(sent.model === undefined ? undefined : { model: sent.model }),
        ...(sent.agent === undefined ? undefined : { agentId: sent.agent.id }),
      };
  }
}

function lineIdsAmong(records: readonly StoredMessageRecord[]): readonly string[] {
  return records.flatMap((record) =>
    record.message.role === MESSAGE_ROLE.USER ? [record.id] : [],
  );
}

interface LinesRead {
  readonly senders: ReadonlyMap<string, LineSent>;
  readonly places: ReadonlyMap<string, LinePlace>;
}

function spokenOnCall(message: StoredUIMessage): boolean {
  if (message.role === MESSAGE_ROLE.SYSTEM) return false;
  const { metadata } = message;

  return "channel" in metadata && metadata.channel === MESSAGE_CHANNEL.VOICE;
}

function transcriptMessageOf(
  record: StoredMessageRecord,
  journalTurns: ReadonlyMap<string, JournalTurn>,
  { senders, places }: LinesRead,
): TranscriptMessage {
  return { ...placedMessageOf(record, journalTurns, { senders, places }), seq: record.seq };
}

function placedMessageOf(
  record: StoredMessageRecord,
  journalTurns: ReadonlyMap<string, JournalTurn>,
  { senders, places }: LinesRead,
): TranscriptMessage {
  if (record.message.role === MESSAGE_ROLE.USER) {
    const sent = senders.get(record.id);
    const place = places.get(record.id);

    return {
      ...record.message,
      clientId: record.clientId,
      ...(sent === undefined ? undefined : { sentBy: senderOf(sent) }),
      sentAt: record.placedAt.getTime(),
      ...(place === undefined ? undefined : { arrivedIn: place }),
    };
  }

  if (spokenOnCall(record.message)) {
    return { ...record.message, sentAt: record.placedAt.getTime() };
  }

  const turn = record.turnId === undefined ? undefined : journalTurns.get(record.turnId);

  if (turn === undefined) return record.message;

  return {
    ...record.message,
    startedAt: turn.startedAt,
    ...(record.finishedAt === undefined ? undefined : { finishedAt: record.finishedAt.getTime() }),
    ...turn.record,
  };
}

const delegationsUnderWay = (
  target: ConversationTarget,
  tools: ToolSet,
  turn: NewestTurn,
): TranscriptEffect<readonly AgentDelegationStart[]> =>
  Effect.gen(function* () {
    if (turn === undefined) return [];
    const read = yield* readMessageByClientId(target.userId, target.conversationId, tools, turn.id);
    const parts = read.ok ? (read.value[0]?.message.parts ?? []) : [];

    const calls = parts
      .filter(isStoredToolPart)
      .filter(
        (part) =>
          storedToolName(part) === AGENT_DELEGATE_TOOL && !isSettledToolPartState(part.state),
      )
      .map((part) => part.toolCallId);

    const children = calls.map((callId) => ({
      callId,
      child: childConversationId(target.conversationId, callId),
    }));

    const started = yield* delegationStartsOf(
      target,
      children.map((each) => each.child),
    );

    return children.flatMap(({ callId, child }) => {
      const at = started.get(child);

      return at === undefined ? [] : [{ callId, startedAt: at.getTime() }];
    });
  });

const subagentStandingsOf = (
  target: ConversationTarget,
): TranscriptEffect<readonly AgentSubagentStanding[]> =>
  Effect.gen(function* () {
    const delegations = yield* delegationsOf(target);

    if (delegations.length === 0) return [];

    const turns = yield* latestTurnsOf(
      target.userId,
      delegations.map((each) => each.childConversationId),
    );

    const now = yield* Clock.currentTimeMillis;

    return delegations.map((each) => ({
      callId: each.callId,
      status: agentStatusOf(turns.get(each.childConversationId), {
        createdAt: each.createdAt,
        now,
      }),
      model: each.model,
      effort: each.effort,
      startedAt: each.createdAt.getTime(),
    }));
  });

const routingOf = (target: ConversationTarget, own: OwnAgent | undefined) =>
  own === undefined
    ? Effect.succeed(Option.none<AgentRouting>())
    : readAgentRouting(target.userId, own.id);

const switchReachOf = (target: ConversationTarget, own: OwnAgent | undefined) =>
  Effect.gen(function* () {
    if (own === undefined) return undefined;

    if (own.machine === AGENT_MACHINE.DEVICE) {
      const mac = (yield* macOffers(target.userId)).find((each) => each.deviceId === own.deviceId);

      return { paidProviders: [], macProviders: mac?.providers ?? [] };
    }

    const missing = yield* unconnectedProviders(target.userId);

    return { paidProviders: Object.values(MODEL_PROVIDER).filter((each) => !missing.has(each)) };
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`an agent's switch reach could not be read: ${failure._tag}`),
        undefined,
      ),
    ),
  );

const withUsage = (
  target: ConversationTarget,
  tools: ToolSet,
  page: TranscriptPage,
  turn: NewestTurn,
  own: OwnAgent | undefined,
  gate: ReadGate = UNGATED,
): TranscriptEffect<TranscriptPage, ModelCatalog> =>
  Effect.gen(function* () {
    const catalog = yield* ModelCatalog;

    const {
      totals,
      offered,
      routing,
      held,
      delegations,
      subagentTitles,
      subagents,
      queue,
      launch,
      switchReach,
    } = yield* Effect.all(
      {
        totals: gate(conversationUsageOf(target.userId, target.conversationId)),
        offered: catalog.read.pipe(Effect.orElseSucceed((): readonly OfferedModel[] => [])),
        routing: gate(routingOf(target, own)),
        held: gate(heldContextOf(target, own)),
        delegations:
          own !== undefined && agentAtWork(page.status)
            ? gate(delegationsUnderWay(target, tools, turn))
            : Effect.succeed<readonly AgentDelegationStart[]>([]),
        subagentTitles:
          own === undefined
            ? Effect.succeed<readonly AgentSubagentTitle[]>([])
            : gate(delegationTitlesOf(target)),
        subagents:
          own === undefined
            ? Effect.succeed<readonly AgentSubagentStanding[]>([])
            : gate(subagentStandingsOf(target)),
        queue: own === undefined ? Effect.succeed(undefined) : gate(queueOnPage(own.id)),
        launch: gate(launchOf(target, own, turn, page.status)),
        switchReach: gate(switchReachOf(target, own)),
      },
      { concurrency: CODER.READ_CONCURRENCY },
    );

    const launchUnstarted =
      launch !== undefined &&
      own?.machine === AGENT_MACHINE.DEVICE &&
      page.status === AGENT_STATUS.FAILED
        ? launchUnstartedOf(turn)
        : undefined;

    const payer = Option.isNone(routing) ? null : routing.value.payer;

    const payerSubscriptionId =
      Option.isNone(routing) || payer === null || !PLAN_PAYERS_NAMED.has(payer)
        ? null
        : routing.value.subscriptionId;

    const priced = usageOfTotals(totals, offered);
    const usage = priced === undefined || payer === null ? priced : { ...priced, payer };
    const context = contextOf(held, routing, withGeminiModels(offered));

    return {
      ...page,
      ...(usage === undefined ? undefined : { usage }),
      ...(payer === null ? undefined : { payer }),
      ...(payerSubscriptionId === null ? undefined : { payerSubscriptionId }),
      ...(context === undefined ? undefined : { context }),
      ...(delegations.length === 0 ? undefined : { delegations }),
      ...(subagentTitles.length === 0 ? undefined : { subagentTitles }),
      ...(subagents.length === 0 ? undefined : { subagents }),
      ...(queue === undefined ? undefined : { queue }),
      ...(launch === undefined ? undefined : { launch }),
      ...(launchUnstarted === undefined ? undefined : { launchUnstarted }),
      ...(switchReach === undefined ? undefined : { switchReach }),
    };
  });

export const transcriptMessagesOf = (
  target: ConversationTarget,
  records: readonly StoredMessageRecord[],
  gate: ReadGate = UNGATED,
): TranscriptEffect<readonly TranscriptMessage[]> =>
  Effect.gen(function* () {
    const lines = lineIdsAmong(records);

    const { journalTurns, ...linesRead } = yield* Effect.all(
      {
        journalTurns: gate(journalTurnsOf(target.userId, records)),
        senders: gate(lineSendersOf(target, lines)),
        places: gate(linePlacesOf(target, lines)),
      },
      { concurrency: CODER.READ_CONCURRENCY },
    );

    return records.map((record) => transcriptMessageOf(record, journalTurns, linesRead));
  });

type Standing = Effect.Success<ReturnType<typeof statusNow>>;

export interface TranscriptHeadPage {
  readonly page: TranscriptPage;
  readonly wakeIn?: number;
}

function pageOfStanding(
  messages: readonly TranscriptMessage[],
  cursor: MessageCursor,
  { status, runStartedAt, failureReason, hostLost, hostAsleep, boot }: Standing,
): TranscriptPage {
  return {
    messages,
    cursor,
    status,
    runStartedAt,
    ...(failureReason === undefined ? undefined : { failureReason }),
    ...(hostLost === undefined ? undefined : { hostLost }),
    ...(hostAsleep === undefined ? undefined : { hostAsleep }),
    ...(boot === undefined ? undefined : { boot }),
  };
}

function pagePast(
  target: ConversationTarget,
  tools: ToolSet,
  after: MessageCursor,
  agent: AgentStart,
  own?: OwnAgent,
): TranscriptEffect<{
  readonly page: TranscriptPage;
  readonly turn: NewestTurn;
  readonly graceEdge: number | undefined;
}> {
  return Effect.gen(function* () {
    const { past, standing } = yield* Effect.all(
      {
        past: listMessagesPast(
          target.userId,
          target.conversationId,
          tools,
          after,
          AGENT_BOUNDS.MESSAGES_PAGE,
        ),
        standing: statusNow(target, agent, own),
      },
      { concurrency: CODER.READ_CONCURRENCY },
    );

    const { read, cursor } = past;
    const messages = yield* transcriptMessagesOf(target, read.ok ? read.value : []);

    return { page: pageOfStanding(messages, cursor, standing), ...standing };
  });
}

export function conversationStatusNow(
  target: ConversationTarget,
  agent: AgentStart,
): TranscriptEffect<AgentStatus> {
  return Effect.map(statusNow(target, agent), ({ status }) => status);
}

export function transcriptHeadOf(
  target: ConversationTarget,
  tools: ToolSet,
  agent: AgentStart,
  own?: OwnAgent,
): TranscriptEffect<TranscriptHeadPage, ModelCatalog> {
  return Effect.gen(function* () {
    const standing = yield* statusNow(target, agent, own);
    const empty = pageOfStanding([], CURSOR_START, standing);
    const page = yield* withUsage(target, tools, empty, standing.turn, own);

    if (!agentAtWork(page.status) || standing.graceEdge === undefined) return { page };
    const now = yield* Clock.currentTimeMillis;

    return { page, wakeIn: Math.max(1, standing.graceEdge - now) };
  });
}

export type DelegationPast =
  | { readonly delegation: AgentDelegation }
  | { readonly delegation: undefined; readonly agentRuns: boolean };

interface DelegationStanding {
  readonly read: DelegationPast;
  readonly graceEdge: number | undefined;
}

function delegationStanding(
  parent: ConversationTarget,
  childConversationId: string,
  agent: AgentStart,
): TranscriptEffect<DelegationStanding> {
  return Effect.gen(function* () {
    const found = yield* readDelegation(parent, childConversationId);

    if (Option.isSome(found)) return { read: { delegation: found.value }, graceEdge: undefined };
    const { status, graceEdge } = yield* statusNow(parent, agent);

    return { read: { delegation: undefined, agentRuns: agentAtWork(status) }, graceEdge };
  });
}

export function delegationNow(
  parent: ConversationTarget,
  childConversationId: string,
  agent: AgentStart,
): TranscriptEffect<DelegationPast> {
  return Effect.map(delegationStanding(parent, childConversationId, agent), ({ read }) => read);
}

export function delegationWithEdge(
  parent: ConversationTarget,
  childConversationId: string,
  agent: AgentStart,
): TranscriptEffect<DelegationStanding> {
  return delegationStanding(parent, childConversationId, agent);
}

export function delegationPast(
  parent: ConversationTarget,
  childConversationId: string,
  agent: AgentStart,
): TranscriptEffect<DelegationPast> {
  return heldUntil(
    delegationStanding(parent, childConversationId, agent),
    ({ read }) => read.delegation !== undefined || !read.agentRuns,
    transcriptTopics(parent),
    CODER.MESSAGES_POLL,
    CODER.MESSAGES_HOLD,
    ({ graceEdge }) => graceEdge,
  ).pipe(
    Effect.map((held) =>
      Option.match(held, {
        onNone: (): DelegationPast => ({ delegation: undefined, agentRuns: true }),
        onSome: ({ read }) => read.read,
      }),
    ),
  );
}

export type TitleAwaited = TranscriptEffect<boolean>;

export const NO_TITLE_AWAITED: TitleAwaited = Effect.succeed(false);

function ownTitleWindow(
  target: ConversationTarget,
  since: Date,
): TranscriptEffect<Option.Option<Date>> {
  return Effect.gen(function* () {
    const own = yield* readAgentHeaderOfConversation(target.userId, target.conversationId);

    if (Option.isNone(own) || own.value.title !== null) return Option.none();
    const turns = yield* latestTurnsOf(target.userId, [target.conversationId]);
    const newest = turns.get(target.conversationId);

    const completed =
      newest?.status === TURN_STATUS.SETTLED &&
      newest.settledAt !== null &&
      newest.settledAt >= since;

    if (!completed) return Option.none();

    const ran = yield* turnsBefore(
      target.userId,
      target.conversationId,
      CODER.TITLE_TURNS,
      undefined,
    );

    return ran.earlier ? Option.none() : Option.some(newest.settledAt);
  });
}

export function titleMayLand(
  parent: ConversationTarget,
  childConversationId?: string,
): TitleAwaited {
  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const since = new Date(now - Duration.toMillis(CODER.TITLE_TIMEOUT));
    const untitled = yield* untitledDelegationsSince(parent, since);

    if (childConversationId !== undefined) return untitled.has(childConversationId);

    return untitled.size > 0 || Option.isSome(yield* ownTitleWindow(parent, since));
  });
}

export type TitleEdge = TranscriptEffect<number | undefined>;

export const NO_TITLE_EDGE: TitleEdge = Effect.succeed(undefined);

export function titleWindowEdge(
  parent: ConversationTarget,
  childConversationId?: string,
): TitleEdge {
  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const bound = Duration.toMillis(CODER.TITLE_TIMEOUT);
    const since = new Date(now - bound);
    const untitled = yield* untitledDelegationsSince(parent, since);

    const named = (child: string) =>
      untitled.has(child) && (childConversationId === undefined || child === childConversationId);

    const workers =
      untitled.size === 0
        ? []
        : (yield* delegationsOf(parent)).filter((each) => named(each.childConversationId));

    const own =
      childConversationId === undefined ? yield* ownTitleWindow(parent, since) : Option.none();

    const opened = [...workers.map((each) => each.createdAt), ...Option.toArray(own)];

    if (opened.length === 0) return undefined;

    return Math.max(...opened.map((at) => at.getTime())) + bound + 1;
  });
}

const holdsFor = (page: TranscriptPage, titleAwaited: TitleAwaited): TranscriptEffect<boolean> => {
  if (page.messages.length > 0) return Effect.succeed(false);

  if (agentAtWork(page.status)) return Effect.succeed(true);

  return titleAwaited;
};

const holdEdgeOf = (
  page: TranscriptPage,
  graceEdge: number | undefined,
  titleEdge: TitleEdge,
): TranscriptEffect<number | undefined> =>
  agentAtWork(page.status) ? Effect.succeed(graceEdge) : titleEdge;

function transcriptTopics(target: ConversationTarget, own?: OwnAgent): readonly SyncTopic[] {
  const conversation: SyncTopic = [TOPIC.CONVERSATION, target.conversationId];

  return own === undefined ? [conversation] : [conversation, [TOPIC.AGENT, own.id]];
}

export function transcriptPast(
  target: ConversationTarget,
  tools: ToolSet,
  after: MessageCursor,
  agent: AgentStart,
  own?: OwnAgent,
  titleAwaited: TitleAwaited = NO_TITLE_AWAITED,
  titleEdge: TitleEdge = NO_TITLE_EDGE,
  poll: Duration.Duration = CODER.MESSAGES_POLL,
): TranscriptEffect<TranscriptPage, ModelCatalog> {
  const look = Effect.gen(function* () {
    const read = yield* pagePast(target, tools, after, agent, own);

    if (!(yield* holdsFor(read.page, titleAwaited))) return { read, holds: false, edge: undefined };

    return { read, holds: true, edge: yield* holdEdgeOf(read.page, read.graceEdge, titleEdge) };
  });

  return heldUntil(
    look,
    ({ holds }) => !holds,
    transcriptTopics(target, own),
    poll,
    CODER.MESSAGES_HOLD,
    ({ edge }) => edge,
  ).pipe(
    Effect.flatMap((held) =>
      Option.isSome(held)
        ? Effect.succeed(held.value.read.read)
        : pagePast(target, tools, after, agent, own),
    ),
    Effect.flatMap(({ page, turn }) => withUsage(target, tools, page, turn, own)),
  );
}

export interface TranscriptNow {
  readonly page: TranscriptPage;
  readonly holds: boolean;
  readonly wakeIn?: number;
}

export function transcriptNow(
  target: ConversationTarget,
  tools: ToolSet,
  after: MessageCursor,
  agent: AgentStart,
  own?: OwnAgent,
  titleAwaited: TitleAwaited = NO_TITLE_AWAITED,
  titleEdge: TitleEdge = NO_TITLE_EDGE,
): TranscriptEffect<TranscriptNow, ModelCatalog> {
  return Effect.gen(function* () {
    const { page, turn, graceEdge } = yield* pagePast(target, tools, after, agent, own);
    const holds = yield* holdsFor(page, titleAwaited);
    const read = { page: yield* withUsage(target, tools, page, turn, own), holds };

    if (!holds) return read;
    const edge = yield* holdEdgeOf(page, graceEdge, titleEdge);

    if (edge === undefined) return read;
    const now = yield* Clock.currentTimeMillis;

    return { ...read, wakeIn: Math.max(1, edge - now) };
  });
}

export interface TranscriptOlder {
  readonly messages: readonly TranscriptMessage[];
  readonly before?: number;
}

export interface TranscriptNewest {
  readonly page: TranscriptPage;
  readonly before?: number;
  readonly rewound?: number;
}

const olderPageOf = (
  target: ConversationTarget,
  read: MessageListRead,
  most: number,
  gate: ReadGate = UNGATED,
): TranscriptEffect<TranscriptOlder> =>
  Effect.gen(function* () {
    if (!read.ok) return { messages: [], before: read.seq };
    const records = read.value;
    const messages = yield* transcriptMessagesOf(target, records, gate);
    const [oldest] = records;

    return records.length < most || oldest === undefined
      ? { messages }
      : { messages, before: oldest.seq };
  });

export function transcriptNewest<A, E, R>(
  target: ConversationTarget,
  tools: ToolSet,
  agent: AgentStart,
  afterRows: (gate: ReadGate) => Effect.Effect<A, E, R>,
  own?: OwnAgent,
): Effect.Effect<
  TranscriptNewest & { readonly afterRows: A },
  StoreFailure | E,
  DatabaseServices | ModelCatalog | R
> {
  return Effect.gen(function* () {
    const catalog = yield* ModelCatalog;
    yield* Effect.forkChild(Effect.ignore(catalog.read), { startImmediately: true });
    const { cursor, rewound } = yield* messageStandingNow(target.userId, target.conversationId);

    const { read, standing } = yield* Effect.all(
      {
        read: listMessagesBefore(
          target.userId,
          target.conversationId,
          tools,
          cursor.seq + 1,
          CODER.NEWEST_PAGE,
        ),
        standing: statusNow(target, agent, own),
      },
      { concurrency: CODER.READ_CONCURRENCY },
    );

    const { status, runStartedAt, failureReason, hostLost, hostAsleep, turn, boot } = standing;

    const unlisted: TranscriptPage = {
      messages: [],
      cursor,
      status,
      runStartedAt,
      ...(failureReason === undefined ? undefined : { failureReason }),
      ...(hostLost === undefined ? undefined : { hostLost }),
      ...(hostAsleep === undefined ? undefined : { hostAsleep }),
      ...(boot === undefined ? undefined : { boot }),
    };

    const permits = yield* Semaphore.make(CODER.READ_CONCURRENCY);
    const gate = Semaphore.withPermit(permits);

    const { older, page, after } = yield* Effect.all(
      {
        older: olderPageOf(target, read, CODER.NEWEST_PAGE, gate),
        page: withUsage(target, tools, unlisted, turn, own, gate),
        after: afterRows(gate),
      },
      { concurrency: "unbounded" },
    );

    return {
      page: { ...page, messages: older.messages },
      afterRows: after,
      ...(older.before === undefined ? undefined : { before: older.before }),
      ...(Option.isNone(rewound) ? undefined : { rewound: rewound.value }),
    };
  });
}

export function transcriptBefore(
  target: ConversationTarget,
  tools: ToolSet,
  before: number,
): TranscriptEffect<TranscriptOlder> {
  return Effect.flatMap(
    listMessagesBefore(
      target.userId,
      target.conversationId,
      tools,
      before,
      AGENT_BOUNDS.MESSAGES_PAGE,
    ),
    (read) => olderPageOf(target, read, AGENT_BOUNDS.MESSAGES_PAGE),
  );
}
