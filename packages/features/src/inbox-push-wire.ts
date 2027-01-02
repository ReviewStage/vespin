import { Schema as EffectSchema, flow, Option } from "effect";
import {
  iosAgentRoute,
  iosAppRouteOf,
  iosCatchUpRoute,
  iosInboxMessageRoute,
} from "./ios-app-links.js";
import { CHAT_ASK_FOCUS, chatAskRoute, chatMessageThreadRoute } from "./ios-chat-ask-route.js";
import { LINK_DESTINATION } from "./link-grammar.js";

export const PUSH_KIND = {
  ASK: "ask",
  POST: "post",
  RUN_FAILED: "run-failed",
  SETTLED: "settled",
  REMINDER: "reminder",
  AGENTS: "agents",
} as const;

export const PUSH_CATEGORY = {
  DECIDE: "inbox-decide",
  REPLY: "inbox-reply",
  POST: "inbox-post",
  REMINDER: "later-reminder",
  RUN_FAILED: "agent-run-failed",
} as const;

export const INBOX_PUSH_ACTION = {
  REPLY: "reply",
  MARK_DONE: "mark-done",
  REMINDER_SNOOZE_1H: "reminder-snooze-1h",
  REMINDER_DONE: "reminder-done",
} as const;

export const INBOX_PUSH_PRESS = {
  CHOOSE: "choose",
  REPLY: "reply",
  MARK_DONE: "mark-done",
  REMINDER_SNOOZE_1H: "reminder-snooze-1h",
  REMINDER_DONE: "reminder-done",
} as const;

const OPTION_PLACE = /^(?:0|[1-9]\d{0,2})$/u;

const idSchema = EffectSchema.NonEmptyString;

const chatPlaceFields = {
  chatId: EffectSchema.optionalKey(idSchema),
  threadRoot: EffectSchema.optionalKey(idSchema),
};

export type PushChatPlace = {
  readonly chatId: string;
  readonly threadRoot?: string;
};

const threadPushSchema = EffectSchema.Struct({
  kind: EffectSchema.Literals([PUSH_KIND.ASK, PUSH_KIND.POST]),
  itemId: idSchema,
  messageId: idSchema,
  agentId: idSchema,
  taskId: EffectSchema.optionalKey(idSchema),
  workspaceId: EffectSchema.optionalKey(idSchema),
  revision: EffectSchema.Int,
  ask: EffectSchema.optionalKey(EffectSchema.String),
  options: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  recommended: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  ...chatPlaceFields,
});

const runFailedPushSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(PUSH_KIND.RUN_FAILED),
  agentId: idSchema,
  taskId: EffectSchema.optionalKey(idSchema),
  turnId: idSchema,
  ...chatPlaceFields,
});

const settledPushSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(PUSH_KIND.SETTLED),
  itemId: idSchema,
});

const agentsPushSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(PUSH_KIND.AGENTS),
  state: EffectSchema.Record(EffectSchema.String, EffectSchema.Unknown),
});

const threadReminderPushSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(PUSH_KIND.REMINDER),
  laterItemId: idSchema,
  itemId: idSchema,
  messageId: idSchema,
});

const chatReminderPushSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(PUSH_KIND.REMINDER),
  laterItemId: idSchema,
  agentId: idSchema,
  ...chatPlaceFields,
  chatId: idSchema,
});

const inboxPushSchema = EffectSchema.Union([
  threadPushSchema,
  runFailedPushSchema,
  settledPushSchema,
  threadReminderPushSchema,
  chatReminderPushSchema,
]);

export type InboxPush = typeof inboxPushSchema.Type;

export type ThreadPushPress =
  | {
      readonly kind: typeof INBOX_PUSH_PRESS.CHOOSE;
      readonly itemId: string;
      readonly messageId: string;
      readonly option: string;
    }
  | {
      readonly kind: typeof INBOX_PUSH_PRESS.REPLY;
      readonly itemId: string;
      readonly text: string;
    };

export type InboxPushPress =
  | ThreadPushPress
  | {
      readonly kind: typeof INBOX_PUSH_PRESS.MARK_DONE;
      readonly itemId: string;
      readonly revision: number;
    }
  | {
      readonly kind: typeof INBOX_PUSH_PRESS.REMINDER_SNOOZE_1H;
      readonly laterItemId: string;
    }
  | {
      readonly kind: typeof INBOX_PUSH_PRESS.REMINDER_DONE;
      readonly laterItemId: string;
    };

export interface InboxPushResponse {
  readonly route?: string;
  readonly press?: InboxPushPress;
}

export interface InboxPushAction {
  readonly actionId: string;
  readonly text?: string;
}

const decodePush = EffectSchema.decodeUnknownOption(inboxPushSchema);

export const inboxPushOf = flow(decodePush, Option.getOrUndefined);

export const agentsPushStateOf = flow(
  EffectSchema.decodeUnknownOption(agentsPushSchema),
  Option.map((push) => push.state),
  Option.getOrUndefined,
);

const EXPO_PUSH_TRIGGER = "push";

const pushTriggerSchema = EffectSchema.Struct({
  type: EffectSchema.Literal(EXPO_PUSH_TRIGGER),
  payload: EffectSchema.Record(EffectSchema.String, EffectSchema.Unknown),
});

const decodePushTrigger = EffectSchema.decodeUnknownOption(pushTriggerSchema);

export interface InboxPushRequest {
  readonly content: { readonly data?: unknown };
  readonly trigger?: unknown;
}

function readFromRequest<Read>(
  request: InboxPushRequest,
  schema: EffectSchema.Codec<Read, unknown>,
): Read | undefined {
  const payload = decodePushTrigger(request.trigger).pipe(
    Option.match({ onNone: () => request.content.data, onSome: ({ payload }) => payload }),
  );

  return Option.getOrUndefined(EffectSchema.decodeUnknownOption(schema)(payload));
}

export function inboxPushOfRequest(request: InboxPushRequest): InboxPush | undefined {
  return readFromRequest(request, inboxPushSchema);
}

const pushKindSchema = EffectSchema.Struct({
  kind: EffectSchema.Literals([
    PUSH_KIND.ASK,
    PUSH_KIND.POST,
    PUSH_KIND.RUN_FAILED,
    PUSH_KIND.SETTLED,
    PUSH_KIND.REMINDER,
  ]),
});

export function inboxPushKindOfRequest(request: InboxPushRequest): InboxPush["kind"] | undefined {
  return readFromRequest(request, pushKindSchema)?.kind;
}

function chatMessageRoute(
  agentId: string,
  messageId: string,
  threadRoot: string | undefined,
): string | undefined {
  return (
    chatMessageThreadRoute(agentId, messageId, threadRoot) ??
    iosAppRouteOf({ kind: LINK_DESTINATION.MESSAGE, agentId, messageId })
  );
}

function routeOf(
  push: Exclude<InboxPush, { readonly kind: typeof PUSH_KIND.SETTLED }>,
  press: InboxPushPress | undefined,
): string | undefined {
  if (
    press?.kind === INBOX_PUSH_PRESS.MARK_DONE ||
    press?.kind === INBOX_PUSH_PRESS.REMINDER_SNOOZE_1H ||
    press?.kind === INBOX_PUSH_PRESS.REMINDER_DONE
  ) {
    return undefined;
  }

  if (push.kind === PUSH_KIND.RUN_FAILED) {
    return push.chatId === undefined
      ? iosAgentRoute(push.agentId)
      : chatMessageRoute(push.agentId, push.chatId, push.threadRoot);
  }

  if (push.kind === PUSH_KIND.REMINDER) {
    return "chatId" in push
      ? chatMessageRoute(push.agentId, push.chatId, push.threadRoot)
      : iosInboxMessageRoute(push.itemId, push.messageId);
  }

  if (push.chatId !== undefined && press === undefined) {
    const { agentId, chatId: message, threadRoot: root } = push;

    return chatAskRoute(
      push.itemId,
      { agentId, message, root, placed: true },
      CHAT_ASK_FOCUS.MESSAGE,
    );
  }

  if (push.kind === PUSH_KIND.ASK && press === undefined) return iosCatchUpRoute(push.itemId);

  return iosAppRouteOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId: push.itemId });
}

function threadPressOf(
  push: typeof threadPushSchema.Type,
  action: InboxPushAction,
): InboxPushPress | undefined {
  if (push.kind === PUSH_KIND.POST && action.actionId === INBOX_PUSH_ACTION.MARK_DONE) {
    return { kind: INBOX_PUSH_PRESS.MARK_DONE, itemId: push.itemId, revision: push.revision };
  }

  if (action.actionId === INBOX_PUSH_ACTION.REPLY) {
    const text = action.text?.trim() ?? "";

    return text === "" ? undefined : { kind: INBOX_PUSH_PRESS.REPLY, itemId: push.itemId, text };
  }

  if (!OPTION_PLACE.test(action.actionId)) return undefined;
  const option = push.options?.[Number.parseInt(action.actionId, 10)];

  return option === undefined
    ? undefined
    : { kind: INBOX_PUSH_PRESS.CHOOSE, itemId: push.itemId, messageId: push.messageId, option };
}

function reminderPressOf(
  push: typeof threadReminderPushSchema.Type | typeof chatReminderPushSchema.Type,
  action: InboxPushAction,
): InboxPushPress | undefined {
  if (action.actionId === INBOX_PUSH_ACTION.REMINDER_SNOOZE_1H) {
    return { kind: INBOX_PUSH_PRESS.REMINDER_SNOOZE_1H, laterItemId: push.laterItemId };
  }

  if (action.actionId === INBOX_PUSH_ACTION.REMINDER_DONE) {
    return { kind: INBOX_PUSH_PRESS.REMINDER_DONE, laterItemId: push.laterItemId };
  }

  return undefined;
}

export function inboxPushResponseOf(
  push: InboxPush | undefined,
  action: InboxPushAction,
): InboxPushResponse | undefined {
  if (push === undefined || push.kind === PUSH_KIND.SETTLED) return undefined;

  const press =
    push.kind === PUSH_KIND.ASK || push.kind === PUSH_KIND.POST
      ? threadPressOf(push, action)
      : push.kind === PUSH_KIND.REMINDER
        ? reminderPressOf(push, action)
        : undefined;

  const route = routeOf(push, press);

  if (route === undefined && press === undefined) return undefined;

  return {
    ...(route === undefined ? undefined : { route }),
    ...(press === undefined ? undefined : { press }),
  };
}
