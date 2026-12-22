import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { LATER_SUBJECT, type LaterSubjectKind } from "@repo/database/later-vocabulary";
import { readAgentReadThrough } from "@repo/database/models/agent-chat-reads";
import {
  type Agent,
  type AgentLatestTurn,
  readAgent,
  readVisibleAgent,
} from "@repo/database/models/agent-store";
import {
  armDueCheck,
  DUE_CHECK_KIND,
  transactionArmingDueChecks,
} from "@repo/database/models/due-checks";
import {
  holdMentionPush,
  holdThreadPush,
  holdTurnPush,
  readOverdueHolders,
  type TakenHold,
  takeAbsentHoldsOf,
} from "@repo/database/models/held-push-store";
import {
  type LaterItem,
  nextLaterReminder,
  readLaterMessage,
  readOverdueLaterReminders,
  takeDueLaterItems,
} from "@repo/database/models/later-items";
import { readManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { latestTurnsOf, turnSendersOf } from "@repo/database/models/message-reads";
import { readLastActive } from "@repo/database/models/presence-store";
import { listPushDevices, type PushDevice } from "@repo/database/models/push-device-store";
import { readTaskHeader } from "@repo/database/models/task-store";
import { readThreadMarks } from "@repo/database/models/thread-reads";
import { turnAsker } from "@repo/database/models/turn-asker";
import { readAccountNames } from "@repo/database/models/workspace-store";
import type { SettledAgentTurn } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { THREAD_KIND } from "@repo/database/thread-read-vocabulary";
import {
  agentFailureWords,
  LIMIT_REACHED_WORDS,
  launchStoppedWords,
} from "@repo/features/agent-failure-words";
import { AGENT_FAILURE, AGENT_KIND, type AgentFailure } from "@repo/features/agent-wire";
import { redactCredentialsKeepingPaths } from "@repo/features/credential-redaction";
import { inboxAgentsTurn, inboxRowOf } from "@repo/features/inbox-digest";
import { PUSH_CATEGORY, PUSH_KIND } from "@repo/features/inbox-push-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  type InboxItem,
  type InboxMessage,
  knownAsk,
  openAskOf,
  recommendedLabels,
} from "@repo/features/inbox-wire";
import { clippedWords, markdownPlainText } from "@repo/features/markdown-plain-text";
import { MENTION_KIND, mentionsIn } from "@repo/features/mention-link";
import { agentName } from "@repo/features/model-label";
import { PRESENCE } from "@repo/features/presence-wire";
import { PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { failureKind } from "@repo/runtime/effect";
import { TURN_STATUS } from "@repo/wire";
import { Clock, Duration, Effect, Option } from "effect";
import { CARRY_ON_OUTCOME, decidedCarryOn } from "../agents/coder-host/carry-on.js";
import {
  agentFailureOf,
  hostLostOf,
  hostVmLapsedOf,
  launchStoppedOf,
  launchUnstartedOf,
} from "../agents/coder-host/status.js";
import { TURN_FAILURE } from "../core.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
  dueCheckMoved,
} from "../due-checks/due-check-handler.js";
import { logStoreFailure } from "../http/store-failure.js";
import {
  inboxItemWaitsOn,
  inboxWaitingCount,
  readInboxItem,
  readInboxItemHome,
} from "../inbox/inbox-store.js";
import { APNS_INTERRUPTION_LEVEL, APNS_PUSH_TYPE, type ApnsPayload, ApnsSender } from "./apns.js";
import { LIVE_ACTIVITY_CAUSE, refreshLiveActivity } from "./live-activities.js";
import { markdownLeads } from "./markdown-leads.js";

const ALERT_BOUND = { TITLE_CHARS: 120, SUBTITLE_CHARS: 120, BODY_CHARS: 240 } as const;

const ALERT_TTL = Duration.hours(24);

const PAYLOAD_BOUND = { BYTES: 4096, SPARE: 64 } as const;

const TURN_FAILED_SUBTITLE = "Turn failed";

const FALLBACK_FAILED_BODY = "The turn failed unexpectedly. Open to inspect or try again.";

const HOST_OFFLINE_BODY = "The agent's machine went offline. Unpushed changes stay on it.";

const FAILURE_SUBTITLE = {
  [AGENT_FAILURE.MODEL]: "Model call failed",
  [AGENT_FAILURE.SANDBOX]: "Sandbox failed",
  [AGENT_FAILURE.GITHUB]: "GitHub unavailable",
  [AGENT_FAILURE.ABANDONED]: "Timed out",
  [AGENT_FAILURE.PROVIDER_KEY]: "API key error",
  [AGENT_FAILURE.MACHINE_SIGN_IN]: "Sign-in required",
  [AGENT_FAILURE.NOT_STARTED]: "Agent never started",
  [AGENT_FAILURE.FAST_ON_OWN_KEY]: "Fast mode unavailable",
  [AGENT_FAILURE.FAST_NOT_ENABLED]: "Fast mode unavailable",
  [AGENT_FAILURE.CONTEXT_OVERFLOW]: "Context limit reached",
  [AGENT_FAILURE.SESSION_ENDED]: "Session ended",
  [AGENT_FAILURE.RUNNER_LOST]: "Run interrupted",
  [AGENT_FAILURE.NO_PROGRESS]: "Stopped responding",
  [AGENT_FAILURE.LINE_UNTAKEN]: "No machine available",
  [AGENT_FAILURE.PLAN_LIMIT]: LIMIT_REACHED_WORDS,
  [AGENT_FAILURE.REFUSAL]: "Provider safeguard",
  [AGENT_FAILURE.CONNECTION_LOST]: "Connection lost",
  [AGENT_FAILURE.PLAN_MISSING]: "No plan connected",
  [AGENT_FAILURE.PLAN_SIGNED_OUT]: "Plan signed out",
  [AGENT_FAILURE.PLAN_UNREADABLE]: "Plan unreadable",
  [AGENT_FAILURE.PLAN_UNREACHABLE]: "Plan unreachable",
  [AGENT_FAILURE.PLAN_INELIGIBLE]: "Plan ineligible",
  [AGENT_FAILURE.CREDENTIAL_MISSING]: "Credentials missing",
  [AGENT_FAILURE.MACHINE_REMOVED]: "Machine removed",
  [AGENT_FAILURE.MACHINE_AWAY]: "Machine offline",
  [AGENT_FAILURE.NOT_REACHED_HERE]: "Machine unreachable",
  [AGENT_FAILURE.MODES_UNSUPPORTED]: "Update machine",
  [AGENT_FAILURE.MODE_REFUSED]: "Permission mode refused",
  [AGENT_FAILURE.DISK_FULL]: "Out of disk space",
  [AGENT_FAILURE.OTHER]: TURN_FAILED_SUBTITLE,
} as const satisfies Record<AgentFailure, string>;

const EXTRA_TURN_FAILURE_COPY = new Map<
  string,
  { readonly category: string; readonly body: string }
>([
  [
    TURN_FAILURE.PERSISTENCE,
    {
      category: "Save failed",
      body: "Could not save the agent's progress.",
    },
  ],
  [
    TURN_FAILURE.INCOMPLETE,
    {
      category: "Turn incomplete",
      body: "The turn ended before the agent finished.",
    },
  ],
  [
    TURN_FAILURE.COMPACTION,
    {
      category: "Compaction failed",
      body: "Could not compact the conversation.",
    },
  ],
]);

const HELD_PUSH_SWEEP = { BATCH: 100, CONCURRENCY: 8 } as const;

const TASKLESS_THREAD_PUSH_API_VERSION = 9;

const POST_CATEGORY_API_VERSION = 26;

const REMINDER_TITLE = "Reminder";

const LATER_REMINDER_SENDS = { CONCURRENCY: 8 } as const;

interface MemberNotification {
  readonly pushType: typeof APNS_PUSH_TYPE.ALERT | typeof APNS_PUSH_TYPE.BACKGROUND;
  readonly payload: ApnsPayload;
  readonly collapseId?: string;
  readonly minApiVersion?: number;
}

type HoldSubject =
  | { readonly itemId: string }
  | { readonly agentId: string; readonly turnId: string }
  | { readonly agentId: string; readonly chatId: string };

interface InboxPushIds {
  readonly itemId: string;
  readonly messageId: string;
  readonly agentId: string;
  readonly taskId?: string;
  readonly workspaceId: string;
  readonly revision: number;
}

type ReminderPlace =
  | { readonly itemId: string; readonly messageId: string }
  | { readonly agentId: string; readonly chatId: string };

type NotificationCompose = (badge: number, device: PushDevice) => MemberNotification;

type ReminderOf = (
  userId: string,
  item: LaterItem,
) => Effect.Effect<Option.Option<NotificationCompose>, StoreFailure, DatabaseServices>;

export interface ThreadPushPost {
  readonly item: InboxItem;
  readonly asked: boolean;
  readonly taskId: string | null;
  readonly workspaceId: string;
}

function bodyWords(text: string): string {
  return clippedWords(
    redactCredentialsKeepingPaths(markdownPlainText(text)),
    ALERT_BOUND.BODY_CHARS,
  );
}

function holdsCredential(text: string): boolean {
  const plain = markdownPlainText(text);

  return (
    redactCredentialsKeepingPaths(text) !== text || redactCredentialsKeepingPaths(plain) !== plain
  );
}

function titleWords(title: string): string {
  const plain = markdownPlainText(title).replaceAll("\n", " ");

  return plain === "" ? title.trim() : plain;
}

function alertOf(title: string, body: string, subtitle?: string) {
  const cleanSubtitle =
    subtitle === undefined ? "" : clippedWords(titleWords(subtitle), ALERT_BOUND.SUBTITLE_CHARS);

  return {
    title: clippedWords(titleWords(title), ALERT_BOUND.TITLE_CHARS),
    ...(cleanSubtitle === "" ? undefined : { subtitle: cleanSubtitle }),
    ...(body === "" ? undefined : { body }),
  };
}

function contextSubtitle(
  agentLabel: string | undefined,
  taskName: string | undefined,
): string | undefined {
  const parts = [agentLabel, taskName].flatMap((part) => {
    const clean = part === undefined ? "" : titleWords(part);

    return clean === "" ? [] : [clean];
  });

  if (parts.length === 2 && parts[0] === parts[1]) return parts[0];

  return parts.length === 0 ? undefined : parts.join(" · ");
}

function readTaskName(
  userId: string,
  taskId: string | null,
): Effect.Effect<string | undefined, never, DatabaseServices> {
  if (taskId === null) return Effect.succeed(undefined);

  return readTaskHeader(userId, taskId).pipe(
    Effect.map(Option.match({ onNone: () => undefined, onSome: (header) => header.name })),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
}

function readContextSubtitle(
  userId: string,
  agentId: string | undefined,
  taskId: string | null,
): Effect.Effect<string | undefined, never, DatabaseServices> {
  return Effect.gen(function* () {
    const agentLabel =
      agentId === undefined
        ? undefined
        : yield* readVisibleAgent(userId, agentId).pipe(
            Effect.map(
              Option.match({
                onNone: () => undefined,
                onSome: (agent) => agentName(agent),
              }),
            ),
            Effect.tapError(logStoreFailure),
            Effect.orElseSucceed(() => undefined),
          );

    const taskName = yield* readTaskName(userId, taskId);

    return contextSubtitle(agentLabel, taskName);
  });
}

function sentenceOf(words: string): string {
  const trimmed = words.trim();

  if (trimmed === "") return FALLBACK_FAILED_BODY;
  const capitalized = `${trimmed[0]?.toUpperCase() ?? ""}${trimmed.slice(1)}`;

  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`;
}

function failedTurnCopy(
  turn: {
    readonly status: string;
    readonly failure: string | null;
    readonly failureDetail: string | null;
  },
  agentLabel: string,
  taskName: string | undefined,
) {
  const hostLost = hostLostOf(turn);
  const hostVmLapsed = hostVmLapsedOf(turn);
  const launchStep = launchStoppedOf(turn);

  let category: string;
  let body: string;

  if (hostLost !== undefined || hostVmLapsed) {
    category = "Machine offline";
    body = HOST_OFFLINE_BODY;
  } else if (launchStep !== undefined) {
    category = "Could not start";
    body = launchStoppedWords(launchStep, undefined, launchUnstartedOf(turn));
  } else {
    const failure = agentFailureOf(turn);
    const extra = turn.failure === null ? undefined : EXTRA_TURN_FAILURE_COPY.get(turn.failure);

    if ((failure === undefined || failure === AGENT_FAILURE.OTHER) && extra !== undefined) {
      category = extra.category;
      body = extra.body;
    } else if (failure !== undefined && failure !== AGENT_FAILURE.OTHER) {
      category = FAILURE_SUBTITLE[failure];
      const words = agentFailureWords(failure, undefined, true);
      body = words === undefined ? FALLBACK_FAILED_BODY : sentenceOf(words);
    } else {
      category = TURN_FAILED_SUBTITLE;
      body = FALLBACK_FAILED_BODY;
    }
  }

  const cleanTask = taskName === undefined ? "" : titleWords(taskName);
  const cleanAgent = titleWords(agentLabel);
  const taskBudget = ALERT_BOUND.SUBTITLE_CHARS - category.length - 3;

  const subtitle =
    cleanTask !== "" && cleanTask !== cleanAgent && taskBudget > 0
      ? `${clippedWords(cleanTask, taskBudget)} · ${category}`
      : category === TURN_FAILED_SUBTITLE
        ? TURN_FAILED_SUBTITLE
        : `${TURN_FAILED_SUBTITLE} · ${category}`;

  return {
    subtitle,
    body: clippedWords(body, ALERT_BOUND.BODY_CHARS),
  };
}

function postedMessage(item: InboxItem, asked: boolean): InboxMessage | undefined {
  const thread = item.thread ?? [];
  const latest = thread.findLast((message) => message.author === INBOX_MESSAGE_AUTHOR.AGENT);

  if (!asked) return latest;

  return thread.find((message) => message.ask?.status === INBOX_ASK_STATUS.OPEN) ?? latest;
}

function actionsOf(message: InboxMessage) {
  const ask = message.ask === undefined ? undefined : knownAsk(message.ask);

  if (ask?.type !== INBOX_ASK.DECIDE || ask.multiple === true) {
    return {
      category: PUSH_CATEGORY.REPLY,
      ...(ask === undefined ? undefined : { ask: ask.type }),
    };
  }

  const recommended = recommendedLabels(ask);

  return {
    category: PUSH_CATEGORY.DECIDE,
    ask: ask.type,
    options: ask.options.map((option) => option.label),
    ...(recommended.length === 0 ? undefined : { recommended }),
  };
}

function readsNotification(device: PushDevice, notification: MemberNotification): boolean {
  const { minApiVersion } = notification;

  return (
    minApiVersion === undefined ||
    (device.apiVersion !== null && device.apiVersion >= minApiVersion)
  );
}

function sendToDevices(
  userId: string,
  devices: readonly PushDevice[],
  compose: NotificationCompose,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const sender = yield* Effect.serviceOption(ApnsSender);

    if (Option.isNone(sender) || devices.length === 0) return;
    const now = yield* Clock.currentTimeMillis;
    const badge = yield* inboxWaitingCount(userId, now);

    yield* Effect.forEach(
      devices,
      (device) => {
        const composed = compose(badge, device);

        if (!readsNotification(device, composed)) return Effect.void;
        const { minApiVersion: _gate, ...notification } = composed;

        const expiration =
          notification.pushType === APNS_PUSH_TYPE.ALERT
            ? Math.floor((now + Duration.toMillis(ALERT_TTL)) / 1000)
            : undefined;

        return sender.value.send({
          ...notification,
          ...(expiration === undefined ? undefined : { expiration }),
          device: {
            token: device.token,
            environment: device.environment,
            bundleId: device.bundleId,
          },
        });
      },
      { discard: true },
    );
  });
}

function presentUntil(userId: string, now: number) {
  return Effect.map(readLastActive(userId), (last) =>
    Option.filter(
      Option.map(last, (at) => at.getTime() + PRESENCE.WINDOW_MS),
      (until) => now < until,
    ),
  );
}

function holdFor(userId: string, subject: HoldSubject, presentUntil: number) {
  const held =
    "itemId" in subject
      ? holdThreadPush(userId, subject.itemId)
      : "chatId" in subject
        ? holdMentionPush(userId, subject.agentId, subject.chatId)
        : holdTurnPush(userId, subject.agentId, subject.turnId);

  return transactionArmingDueChecks(
    Effect.andThen(
      held,
      armDueCheck({ kind: DUE_CHECK_KIND.HELD_PUSH, id: userId, dueAt: presentUntil }),
    ),
  );
}

function pushToMember(
  userId: string,
  compose: NotificationCompose,
  hold?: HoldSubject,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const sender = yield* Effect.serviceOption(ApnsSender);

    if (Option.isNone(sender)) return;

    const devices = (yield* listPushDevices(userId)).filter(
      (device) => device.notify !== PUSH_NOTIFY.NEVER,
    );

    if (devices.length === 0) return;

    const present =
      hold === undefined
        ? Option.none<number>()
        : yield* presentUntil(userId, yield* Clock.currentTimeMillis);

    if (hold === undefined || Option.isNone(present)) {
      return yield* sendToDevices(userId, devices, compose);
    }

    if (devices.some((device) => device.notify === PUSH_NOTIFY.AWAY)) {
      yield* holdFor(userId, hold, present.value);
    }

    yield* sendToDevices(
      userId,
      devices.filter((device) => device.notify === PUSH_NOTIFY.ALWAYS),
      compose,
    );
  });
}

function payloadBytes(payload: ApnsPayload): number {
  return new TextEncoder().encode(JSON.stringify(payload)).length;
}

function withMarkdown(payload: ApnsPayload, text: string, body: string | undefined): ApnsPayload {
  if (holdsCredential(text)) return payload;

  const room = PAYLOAD_BOUND.BYTES - PAYLOAD_BOUND.SPARE;
  let markdown: string | undefined;

  for (const lead of markdownLeads(text)) {
    if (payloadBytes({ ...payload, markdown: lead }) > room) break;
    markdown = lead;
  }

  return markdown === undefined || markdown === body ? payload : { ...payload, markdown };
}

function threadPostNotification(
  post: ThreadPushPost,
  subtitle?: string,
): NotificationCompose | undefined {
  const { item, asked, taskId, workspaceId } = post;
  const message = postedMessage(item, asked);

  if (message === undefined) return undefined;

  const ids: InboxPushIds = {
    itemId: item.id,
    messageId: message.id,
    agentId: item.agentId,
    ...(taskId === null ? undefined : { taskId }),
    workspaceId,
    revision: item.revision,
  };

  const { category: askCategory, ...actions } = actionsOf(message);
  const kind = message.ask?.status === INBOX_ASK_STATUS.OPEN ? PUSH_KIND.ASK : PUSH_KIND.POST;

  const alert = alertOf(item.title, bodyWords(message.text), subtitle);

  return (badge, device) => {
    const category =
      kind === PUSH_KIND.POST &&
      device.apiVersion !== null &&
      device.apiVersion >= POST_CATEGORY_API_VERSION
        ? PUSH_CATEGORY.POST
        : askCategory;

    const basePayload: ApnsPayload = {
      aps: {
        alert,
        "thread-id": taskId ?? item.agentId,
        category,
        "mutable-content": 1,
        sound: "default",
        badge,
      },
      kind,
      ...ids,
      ...actions,
    };

    const fitted =
      alert.subtitle !== undefined &&
      payloadBytes(basePayload) > PAYLOAD_BOUND.BYTES - PAYLOAD_BOUND.SPARE
        ? {
            ...basePayload,
            aps: {
              ...basePayload.aps,
              alert: alertOf(item.title, bodyWords(message.text)),
            },
          }
        : basePayload;

    return {
      pushType: APNS_PUSH_TYPE.ALERT,
      collapseId: item.id,
      ...(taskId === null ? { minApiVersion: TASKLESS_THREAD_PUSH_API_VERSION } : undefined),
      payload: withMarkdown(fitted, message.text, alert.body),
    };
  };
}

function agentTurnNotification(agent: Agent, turnId: string, body: string, subtitle?: string) {
  return (badge: number): MemberNotification => ({
    pushType: APNS_PUSH_TYPE.ALERT,
    collapseId: agent.id,
    payload: {
      aps: {
        alert: alertOf(agentName(agent), body, subtitle),
        "thread-id": agent.taskId ?? agent.id,
        category: PUSH_CATEGORY.RUN_FAILED,
        "mutable-content": 1,
        sound: "default",
        badge,
      },
      kind: PUSH_KIND.RUN_FAILED,
      agentId: agent.id,
      ...(agent.taskId === null ? undefined : { taskId: agent.taskId }),
      turnId,
    },
  });
}

function turnRecipient(agent: Agent) {
  return agent.kind === AGENT_KIND.MANAGER
    ? turnAsker({ userId: agent.userId, conversationId: agent.conversationId })
    : Effect.succeed(agent.userId);
}

function hasActiveManagerStarter(
  agent: Agent,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  if (agent.startedByAgentId === null) return Effect.succeed(false);

  return Effect.map(
    readAgent(agent.userId, agent.startedByAgentId),
    Option.exists(
      (starter) =>
        starter.kind === AGENT_KIND.MANAGER &&
        starter.archivedAt === null &&
        starter.organizationId === agent.organizationId,
    ),
  );
}

function suppressFailedTurn(
  agent: Agent,
  turnId: string,
  standing?: AgentLatestTurn,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    if (yield* hasActiveManagerStarter(agent)) return true;

    if (agent.kind === AGENT_KIND.MANAGER) {
      const senders = yield* turnSendersOf(agent.userId, agent.conversationId, turnId);

      if (!senders.has(MESSAGE_SENDER.MEMBER)) return true;
    }

    const latest =
      standing ??
      (yield* latestTurnsOf(agent.userId, [agent.conversationId])).get(agent.conversationId);

    if (latest !== undefined && latest.id !== turnId) return true;

    if (latest === undefined) return false;
    const carryOn = yield* decidedCarryOn(agent, latest);

    return (
      carryOn.outcome === CARRY_ON_OUTCOME.RESUME || carryOn.outcome === CARRY_ON_OUTCOME.QUEUE_NEXT
    );
  });
}

function turnNotification(
  agent: Agent,
  recipient: string,
  turn: {
    readonly id: string;
    readonly status: string;
    readonly failure: string | null;
    readonly failureDetail: string | null;
  },
  standing?: AgentLatestTurn,
) {
  return Effect.gen(function* () {
    if (
      turn.status !== TURN_STATUS.FAILED ||
      (yield* suppressFailedTurn(agent, turn.id, standing))
    ) {
      return Option.none<(badge: number) => MemberNotification>();
    }

    const taskName = yield* readTaskName(recipient, agent.taskId);
    const { subtitle, body } = failedTurnCopy(turn, agentName(agent), taskName);

    return Option.some(agentTurnNotification(agent, turn.id, body, subtitle));
  });
}

export function pushThreadPost(
  post: ThreadPushPost,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  const recipient = post.item.waitsOn?.userId;

  if (recipient === undefined || postedMessage(post.item, post.asked) === undefined) {
    return Effect.void;
  }

  return Effect.gen(function* () {
    const subtitle = yield* readContextSubtitle(recipient, post.item.agentId, post.taskId);
    const compose = threadPostNotification(post, subtitle);

    if (compose === undefined) return;
    yield* pushToMember(recipient, compose, { itemId: post.item.id });
    yield* refreshLiveActivity(
      recipient,
      post.asked ? LIVE_ACTIVITY_CAUSE.ASKED : LIVE_ACTIVITY_CAUSE.ROUTINE,
    );
  });
}

interface ChatMention {
  readonly chatId: string;
  readonly authorName: string;
  readonly text: string;
}

function mentionNotification(
  userId: string,
  agent: Agent,
  { chatId, authorName, text }: ChatMention,
): Effect.Effect<NotificationCompose, never, DatabaseServices> {
  return Effect.gen(function* () {
    const taskName = yield* readTaskName(userId, agent.taskId);
    const alert = alertOf(authorName, bodyWords(text), contextSubtitle(agentName(agent), taskName));

    const payload = (badge: number): ApnsPayload => ({
      aps: {
        alert,
        "thread-id": agent.taskId ?? agent.id,
        "mutable-content": 1,
        sound: "default",
        badge,
      },
      kind: PUSH_KIND.MENTION,
      agentId: agent.id,
      chatId,
    });

    return (badge) => ({
      pushType: APNS_PUSH_TYPE.ALERT,
      collapseId: chatId,
      payload: withMarkdown(payload(badge), text, alert.body),
    });
  });
}

function peopleMentioned(text: string): Set<string> {
  return new Set(
    mentionsIn(text, null).flatMap(({ mention }) =>
      mention.kind === MENTION_KIND.PERSON ? [mention.userId] : [],
    ),
  );
}

export function pushChatMentions(
  senderId: string,
  agentId: string,
  chat: { readonly id: string; readonly text: string },
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  const mentioned = peopleMentioned(chat.text);
  mentioned.delete(senderId);

  if (mentioned.size === 0) return Effect.void;

  return Effect.gen(function* () {
    const authorName = (yield* readAccountNames([senderId])).get(senderId);

    if (authorName === undefined) return;

    yield* Effect.forEach(
      mentioned,
      (userId) =>
        Effect.gen(function* () {
          const agent = yield* readVisibleAgent(userId, agentId);

          if (Option.isNone(agent)) return;

          const compose = yield* mentionNotification(userId, agent.value, {
            chatId: chat.id,
            authorName,
            text: chat.text,
          });

          yield* pushToMember(userId, compose, { agentId, chatId: chat.id });
        }),
      { discard: true },
    );
  });
}

export function pushThreadSettled(
  itemId: string,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const recipient = yield* inboxItemWaitsOn(itemId);

    if (Option.isNone(recipient)) return;
    yield* pushToMember(recipient.value, (badge) => ({
      pushType: APNS_PUSH_TYPE.BACKGROUND,
      payload: { aps: { "content-available": 1, badge }, kind: PUSH_KIND.SETTLED, itemId },
    }));
    yield* refreshLiveActivity(recipient.value, LIVE_ACTIVITY_CAUSE.ROUTINE);
  });
}

export function pushSettledTurn(
  turn: SettledAgentTurn,
  found: Option.Option<Agent>,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  if (turn.status !== TURN_STATUS.FAILED) return Effect.void;

  if (turn.handOverRefused === true) return Effect.void;

  return Effect.gen(function* () {
    if (Option.isNone(found)) return;
    const agent = found.value;

    const recipient = yield* turnRecipient(agent);

    const compose = yield* turnNotification(agent, recipient, {
      id: turn.turnId,
      status: turn.status,
      failure: turn.failure,
      failureDetail: turn.failureDetail,
    });

    if (Option.isNone(compose)) return;
    yield* pushToMember(recipient, compose.value, { agentId: agent.id, turnId: turn.turnId });
  });
}

function stillWaitingPost(userId: string, itemId: string) {
  return Effect.gen(function* () {
    const stored = yield* readInboxItem(userId, itemId);

    if (Option.isNone(stored)) return Option.none<ThreadPushPost>();
    const { item } = stored.value;
    const asks = openAskOf(item.thread ?? []) !== undefined && !inboxAgentsTurn(inboxRowOf(item));

    const waiting =
      item.status === INBOX_STATUS.OPEN &&
      item.waitsOn?.userId === userId &&
      (asks || item.unread === true);

    if (!waiting) return Option.none<ThreadPushPost>();
    const home = yield* readInboxItemHome(userId, itemId);

    return Option.map(home, ({ taskId, workspaceId }) => ({
      item,
      asked: asks,
      taskId,
      workspaceId,
    }));
  });
}

function stillStandingTurn(userId: string, agentId: string, turnId: string) {
  return Effect.gen(function* () {
    const agent = yield* readAgent(userId, agentId);

    if (Option.isNone(agent)) return Option.none<(badge: number) => MemberNotification>();

    const latest = (yield* latestTurnsOf(agent.value.userId, [agent.value.conversationId])).get(
      agent.value.conversationId,
    );

    return latest?.id === turnId
      ? yield* turnNotification(agent.value, userId, latest, latest)
      : Option.none<(badge: number) => MemberNotification>();
  });
}

function stillUnreadMention(userId: string, agentId: string, chatId: string) {
  return Effect.gen(function* () {
    const agent = yield* readVisibleAgent(userId, agentId);
    const message = yield* readManagerChatMessage(userId, agentId, chatId);

    if (Option.isNone(agent) || Option.isNone(message)) return Option.none();
    const { authorName, text, threadRoot, createdAt } = message.value;

    if (!peopleMentioned(text).has(userId)) return Option.none();

    const [thread] = yield* readThreadMarks(userId, THREAD_KIND.MANAGER_CHAT, [
      { agentId, threadId: threadRoot ?? chatId },
    ]);

    const chatRead = threadRoot === null ? yield* readAgentReadThrough(userId, agentId) : null;
    const reads = [thread?.readThrough ?? null, chatRead];

    if (reads.some((through) => through !== null && through >= createdAt)) return Option.none();

    return Option.some(
      yield* mentionNotification(userId, agent.value, { chatId, authorName, text }),
    );
  });
}

function heldNotification(hold: TakenHold) {
  return Effect.gen(function* () {
    const { userId, inboxItemId, agentId, turnId, chatId } = hold;

    if (inboxItemId !== null) {
      const post = yield* stillWaitingPost(userId, inboxItemId);

      if (Option.isNone(post)) return Option.none();

      const subtitle = yield* readContextSubtitle(
        userId,
        post.value.item.agentId,
        post.value.taskId,
      );

      return Option.fromUndefinedOr(threadPostNotification(post.value, subtitle));
    }

    if (agentId !== null && chatId !== null) {
      return yield* stillUnreadMention(userId, agentId, chatId);
    }

    if (agentId === null || turnId === null) return Option.none();

    return yield* stillStandingTurn(userId, agentId, turnId);
  });
}

function quietly(compose: NotificationCompose): NotificationCompose {
  return (badge, device) => {
    const notification = compose(badge, device);
    const { sound: _sound, ...aps } = notification.payload.aps;

    return {
      ...notification,
      payload: {
        ...notification.payload,
        aps: { ...aps, "interruption-level": APNS_INTERRUPTION_LEVEL.PASSIVE },
      },
    };
  };
}

function notSent(failure: StoreFailure) {
  return Effect.logWarning("a held push was not sent", failure);
}

function heldCompose(hold: TakenHold) {
  return heldNotification(hold).pipe(
    Effect.map(Option.map((compose) => ({ heldAt: hold.heldAt.getTime(), compose }))),
    Effect.catch((failure) => Effect.as(notSent(failure), Option.none())),
  );
}

function releaseEach(userId: string, taken: readonly TakenHold[]) {
  return Effect.gen(function* () {
    const composed = yield* Effect.forEach(taken, heldCompose, {
      concurrency: HELD_PUSH_SWEEP.CONCURRENCY,
    });

    const [newest, ...older] = composed
      .flatMap((each) => (Option.isSome(each) ? [each.value] : []))
      .toSorted((left, right) => right.heldAt - left.heldAt);

    if (newest === undefined) return;

    const away = (yield* listPushDevices(userId)).filter(
      (device) => device.notify === PUSH_NOTIFY.AWAY,
    );

    yield* Effect.forEach(
      older,
      ({ compose }) => sendToDevices(userId, away, quietly(compose)).pipe(Effect.catch(notSent)),
      { concurrency: HELD_PUSH_SWEEP.CONCURRENCY, discard: true },
    );
    yield* sendToDevices(userId, away, newest.compose);
  }).pipe(Effect.catch(notSent));
}

export const heldPushDueCheck: DueCheckHandler = {
  handle: (userId) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;

      const taken = yield* takeAbsentHoldsOf(
        userId,
        new Date(now - PRESENCE.WINDOW_MS),
        HELD_PUSH_SWEEP.BATCH,
      );

      if (taken.length === 0) {
        return Option.match(yield* presentUntil(userId, now), {
          onNone: () => DUE_CHECK_SETTLED,
          onSome: dueCheckMoved,
        });
      }

      yield* releaseEach(userId, taken);

      return taken.length === HELD_PUSH_SWEEP.BATCH ? dueCheckMoved(now + 1000) : DUE_CHECK_ACTED;
    }),
  overdue: (now, graceMs, limit) =>
    Effect.map(readOverdueHolders(new Date(now - graceMs), PRESENCE.WINDOW_MS, limit), (holders) =>
      holders.map(({ userId, dueAt }) => ({ id: userId, dueAt: dueAt.getTime() })),
    ),
};

function reminderNotification(
  laterItemId: string,
  text: string,
  thread: string,
  place: ReminderPlace,
  subtitle?: string,
): NotificationCompose {
  const alert = alertOf(REMINDER_TITLE, bodyWords(text), subtitle);

  return (badge) => ({
    pushType: APNS_PUSH_TYPE.ALERT,
    collapseId: laterItemId,
    payload: withMarkdown(
      {
        aps: {
          alert,
          "thread-id": thread,
          category: PUSH_CATEGORY.REMINDER,
          "mutable-content": 1,
          sound: "default",
          badge,
        },
        kind: PUSH_KIND.REMINDER,
        laterItemId,
        ...place,
      },
      text,
      alert.body,
    ),
  });
}

const messageReminder: ReminderOf = (userId, item) =>
  Effect.gen(function* () {
    const { id, messageId } = item;

    if (messageId === null) return Option.none();
    const found = yield* readLaterMessage(messageId);

    if (Option.isNone(found)) return Option.none();
    const { text, itemId, agentId, chatId } = found.value;

    const agent =
      agentId === null || chatId === null
        ? Option.none<Agent>()
        : yield* readVisibleAgent(userId, agentId);

    if (Option.isSome(agent) && agentId !== null && chatId !== null) {
      const thread = agent.value.taskId ?? agent.value.id;
      const taskName = yield* readTaskName(userId, agent.value.taskId);
      const subtitle = contextSubtitle(agentName(agent.value), taskName);

      return Option.some(reminderNotification(id, text, thread, { agentId, chatId }, subtitle));
    }

    if (itemId === null) return Option.none();
    const home = yield* readInboxItemHome(userId, itemId);

    if (Option.isNone(home)) return Option.none();
    const subtitle = yield* readContextSubtitle(userId, home.value.agentId, home.value.taskId);

    return Option.some(
      reminderNotification(
        id,
        text,
        home.value.taskId ?? home.value.agentId,
        { itemId, messageId },
        subtitle,
      ),
    );
  });

const REMINDER_OF: Record<LaterSubjectKind, ReminderOf> = {
  [LATER_SUBJECT.MESSAGE]: messageReminder,
};

function sendReminder(userId: string, devices: readonly PushDevice[], item: LaterItem) {
  return Effect.gen(function* () {
    const compose = yield* REMINDER_OF[item.subjectKind](userId, item);

    if (Option.isNone(compose)) return;
    yield* sendToDevices(userId, devices, compose.value);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a reminder push was not sent: ${failureKind(failure)}`),
    ),
  );
}

export const laterReminderDueCheck: DueCheckHandler = {
  handle: (userId) =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      const due = yield* nextLaterReminder(userId);

      if (due === null) return DUE_CHECK_SETTLED;

      if (due.getTime() > now) return dueCheckMoved(due.getTime());

      const devices = (yield* listPushDevices(userId)).filter(
        (device) => device.notify !== PUSH_NOTIFY.NEVER,
      );

      const always = devices.filter((device) => device.notify === PUSH_NOTIFY.ALWAYS);

      const present = devices.some((device) => device.notify === PUSH_NOTIFY.AWAY)
        ? yield* presentUntil(userId, now)
        : Option.none<number>();

      if (Option.isSome(present) && always.length === 0) return dueCheckMoved(present.value);
      const taken = yield* takeDueLaterItems(userId);

      yield* Effect.forEach(
        taken.items,
        (item) => sendReminder(userId, Option.isSome(present) ? always : devices, item),
        { concurrency: LATER_REMINDER_SENDS.CONCURRENCY, discard: true },
      );

      const next = yield* nextLaterReminder(userId);

      return next === null ? DUE_CHECK_ACTED : dueCheckMoved(next.getTime());
    }),
  overdue: (now, graceMs, limit) =>
    Effect.map(readOverdueLaterReminders(new Date(now - graceMs), limit), (reminders) =>
      reminders.map(({ userId, dueAt }) => ({ id: userId, dueAt: dueAt.getTime() })),
    ),
};
