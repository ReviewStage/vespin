import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { LATER_SUBJECT, type LaterSubjectKind } from "@repo/database/later-vocabulary";
import { readAccountPreferences } from "@repo/database/models/account-store";
import { type Agent, readAgent, readVisibleAgent } from "@repo/database/models/agent-store";
import {
  armDueCheck,
  DUE_CHECK_KIND,
  transactionArmingDueChecks,
} from "@repo/database/models/due-checks";
import {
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
import { latestTurnsOf, readMessageByClientId } from "@repo/database/models/message-reads";
import { readLastActive } from "@repo/database/models/presence-store";
import { listPushDevices, type PushDevice } from "@repo/database/models/push-device-store";
import { turnAsker } from "@repo/database/models/turn-asker";
import type { SettledAgentTurn } from "@repo/database/models/writer";
import { LIMIT_REACHED_WORDS } from "@repo/features/agent-failure-words";
import { AGENT_KIND } from "@repo/features/agent-wire";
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
import { agentName } from "@repo/features/model-label";
import { PRESENCE } from "@repo/features/presence-wire";
import { PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { failureKind } from "@repo/runtime/effect";
import { TURN_STATUS } from "@repo/wire";
import { Clock, Effect, Option } from "effect";
import {
  type AgentOfSettledTurn,
  agentOfSettledTurn,
} from "../agents/coder-host/agent-of-settled-turn.js";
import { lastSaid } from "../agents/coder-host/starter-report.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { TURN_FAILURE } from "../core.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
  dueCheckMoved,
} from "../due-checks/due-check-handler.js";
import {
  inboxItemWaitsOn,
  inboxWaitingCount,
  readInboxItem,
  readInboxItemHome,
} from "../inbox/inbox-store.js";
import { APNS_INTERRUPTION_LEVEL, APNS_PUSH_TYPE, type ApnsPayload, ApnsSender } from "./apns.js";
import { LIVE_ACTIVITY_CAUSE, refreshLiveActivity } from "./live-activities.js";
import { markdownLeads } from "./markdown-leads.js";

const ALERT_BOUND = { TITLE_CHARS: 120, BODY_CHARS: 240 } as const;

const PAYLOAD_BOUND = { BYTES: 4096, SPARE: 64 } as const;

const RUN_FAILED_BODY = "Your agent failed.";

const TURN_FINISHED_BODY = "Your agent finished.";

const HELD_PUSH_SWEEP = { BATCH: 100, CONCURRENCY: 8 } as const;

const TASKLESS_THREAD_PUSH_API_VERSION = 9;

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
  | { readonly agentId: string; readonly turnId: string };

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

type ReminderOf = (
  userId: string,
  item: LaterItem,
) => Effect.Effect<
  Option.Option<(badge: number) => MemberNotification>,
  StoreFailure,
  DatabaseServices
>;

export interface ThreadPushPost {
  readonly item: InboxItem;
  readonly asked: boolean;
  readonly taskId: string | null;
  readonly workspaceId: string;
}

function bodyWords(text: string): string {
  return clippedWords(markdownPlainText(text), ALERT_BOUND.BODY_CHARS);
}

function titleWords(title: string): string {
  const plain = markdownPlainText(title).replaceAll("\n", " ");

  return plain === "" ? title.trim() : plain;
}

function alertOf(title: string, body: string) {
  return {
    title: clippedWords(titleWords(title), ALERT_BOUND.TITLE_CHARS),
    ...(body === "" ? undefined : { body }),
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
  compose: (badge: number) => MemberNotification,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const sender = yield* Effect.serviceOption(ApnsSender);

    if (Option.isNone(sender) || devices.length === 0) return;
    const composed = compose(yield* inboxWaitingCount(userId, yield* Clock.currentTimeMillis));
    const { minApiVersion: _gate, ...notification } = composed;

    yield* Effect.forEach(
      devices.filter((device) => readsNotification(device, composed)),
      ({ token, environment, bundleId }) =>
        sender.value.send({ ...notification, device: { token, environment, bundleId } }),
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
  compose: (badge: number) => MemberNotification,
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
): ((badge: number) => MemberNotification) | undefined {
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

  const { category, ...actions } = actionsOf(message);
  const kind = message.ask?.status === INBOX_ASK_STATUS.OPEN ? PUSH_KIND.ASK : PUSH_KIND.POST;

  const alert = alertOf(item.title, bodyWords(message.text));

  return (badge) => ({
    pushType: APNS_PUSH_TYPE.ALERT,
    collapseId: item.id,
    ...(taskId === null ? { minApiVersion: TASKLESS_THREAD_PUSH_API_VERSION } : undefined),
    payload: withMarkdown(
      {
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
      },
      message.text,
      alert.body,
    ),
  });
}

function agentTurnNotification(agent: Agent, turnId: string, body: string) {
  return (badge: number): MemberNotification => ({
    pushType: APNS_PUSH_TYPE.ALERT,
    collapseId: agent.id,
    payload: {
      aps: {
        alert: alertOf(agentName(agent), body),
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

function inboxOff(userId: string) {
  return Effect.map(readAccountPreferences(userId), (row) => row?.preferences.inbox === false);
}

function replyWords(agent: Agent, turnId: string) {
  return Effect.map(
    readMessageByClientId(agent.userId, agent.conversationId, CODER_TOOL_SET, turnId),
    (journal) => {
      const [newest] = journal.ok ? journal.value : [];
      const said = newest === undefined ? undefined : lastSaid(newest.message);
      const words = said === undefined ? "" : bodyWords(said);

      return words === "" ? TURN_FINISHED_BODY : words;
    },
  );
}

function turnRecipient(agent: Agent) {
  return agent.kind === AGENT_KIND.MANAGER
    ? turnAsker({ userId: agent.userId, conversationId: agent.conversationId })
    : Effect.succeed(agent.userId);
}

function turnNotification(
  agent: Agent,
  recipient: string,
  turn: { readonly id: string; readonly status: string; readonly failure: string | null },
) {
  return Effect.gen(function* () {
    if (turn.status === TURN_STATUS.FAILED) {
      const body = turn.failure === TURN_FAILURE.PLAN_LIMIT ? LIMIT_REACHED_WORDS : RUN_FAILED_BODY;

      return Option.some(agentTurnNotification(agent, turn.id, body));
    }

    if (turn.status !== TURN_STATUS.SETTLED || !(yield* inboxOff(recipient))) {
      return Option.none<(badge: number) => MemberNotification>();
    }

    return Option.some(agentTurnNotification(agent, turn.id, yield* replyWords(agent, turn.id)));
  });
}

export function pushThreadPost(
  post: ThreadPushPost,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  const compose = threadPostNotification(post);
  const recipient = post.item.waitsOn?.userId;

  if (compose === undefined || recipient === undefined) return Effect.void;

  return Effect.andThen(
    pushToMember(recipient, compose, { itemId: post.item.id }),
    refreshLiveActivity(
      recipient,
      post.asked ? LIVE_ACTIVITY_CAUSE.ASKED : LIVE_ACTIVITY_CAUSE.ROUTINE,
    ),
  );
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
  agentOfTurn: AgentOfSettledTurn = agentOfSettledTurn(turn),
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  if (turn.status !== TURN_STATUS.FAILED && turn.status !== TURN_STATUS.SETTLED) {
    return Effect.void;
  }

  if (turn.handOverRefused === true) return Effect.void;

  return Effect.gen(function* () {
    const found = yield* agentOfTurn;

    if (Option.isNone(found)) return;
    const agent = found.value;

    const recipient = yield* turnRecipient(agent);

    const compose = yield* turnNotification(agent, recipient, {
      id: turn.turnId,
      status: turn.status,
      failure: turn.failure,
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
      ? yield* turnNotification(agent.value, userId, latest)
      : Option.none<(badge: number) => MemberNotification>();
  });
}

function heldNotification(hold: TakenHold) {
  return Effect.gen(function* () {
    const { userId, inboxItemId, agentId, turnId } = hold;

    if (inboxItemId !== null) {
      const post = yield* stillWaitingPost(userId, inboxItemId);

      return Option.flatMap(post, (each) => Option.fromUndefinedOr(threadPostNotification(each)));
    }

    if (agentId === null || turnId === null) return Option.none();

    return yield* stillStandingTurn(userId, agentId, turnId);
  });
}

function quietly(compose: (badge: number) => MemberNotification) {
  return (badge: number): MemberNotification => {
    const notification = compose(badge);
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
  body: string,
  thread: string,
  place: ReminderPlace,
) {
  return (badge: number): MemberNotification => ({
    pushType: APNS_PUSH_TYPE.ALERT,
    collapseId: laterItemId,
    payload: {
      aps: { alert: alertOf(REMINDER_TITLE, body), "thread-id": thread, sound: "default", badge },
      kind: PUSH_KIND.REMINDER,
      laterItemId,
      ...place,
    },
  });
}

const messageReminder: ReminderOf = (userId, item) =>
  Effect.gen(function* () {
    const { id, messageId } = item;

    if (messageId === null) return Option.none();
    const found = yield* readLaterMessage(messageId);

    if (Option.isNone(found)) return Option.none();
    const { text, itemId, agentId, chatId } = found.value;
    const body = bodyWords(text);

    const agent =
      agentId === null || chatId === null
        ? Option.none<Agent>()
        : yield* readVisibleAgent(userId, agentId);

    if (Option.isSome(agent) && agentId !== null && chatId !== null) {
      const thread = agent.value.taskId ?? agent.value.id;

      return Option.some(reminderNotification(id, body, thread, { agentId, chatId }));
    }

    if (itemId === null) return Option.none();

    return Option.map(yield* readInboxItemHome(userId, itemId), (home) =>
      reminderNotification(id, body, home.taskId ?? home.agentId, { itemId, messageId }),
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
