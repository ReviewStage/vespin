import { memberDb } from "@repo/database/core/scoped-db";
import { readChosenIdHolder } from "@repo/database/models/agent-store";
import {
  deleteSlackTeamInstallations,
  slackTeamWorkspaces,
} from "@repo/database/models/slack-installation-store";
import {
  type SlackManagerApp,
  slackManagerAppByAgentId,
  uninstallSlackManagerApp,
} from "@repo/database/models/slack-manager-app-store";
import { storeWriter } from "@repo/database/models/writer";
import { wireUuidSchema } from "@repo/features";
import { INBOX_MISSING } from "@repo/features/inbox-ask-words";
import { EMPTY_INBOX_DRAFT, inboxMissing, inboxThreadSend } from "@repo/features/inbox-draft";
import {
  INBOX_ASK,
  INBOX_REPLY,
  type InboxAnswers,
  type InboxItem,
  knownAsk,
} from "@repo/features/inbox-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { escapeHtmlText } from "@repo/features/text-escape";
import { causeKind } from "@repo/runtime/effect";
import { type UnparsedWireValue, unparsedWire, WireValueSchema } from "@repo/wire";
import { send } from "@vercel/queue";
import {
  Config,
  ConfigProvider,
  Context,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Result,
  Schema,
} from "effect";
import { HttpRouter, HttpServerRequest } from "effect/http";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { presentSecret } from "../environment.js";
import { afterResponse } from "../http/after-response.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  HOSTED_REFUSAL_STATUS,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  parseJsonBytes,
} from "../http/http-effect.js";
import { answerAsMember } from "../inbox/inbox-procedures.js";
import { askOfAlias, INBOX_ASK_ANSWER, readInboxItem } from "../inbox/inbox-store.js";
import {
  type WebhookCredential,
  type WebhookSource,
  webhookIngress,
} from "../intake/webhook-ingress.js";
import { WEBHOOK_PROVIDER } from "../intake/webhook-metrics.js";
import { hostedKeyRing } from "../orpc/base.js";
import { QUEUE_ACKNOWLEDGED, QUEUE_UNDECODABLE, queueConsumer } from "../queues/queue-consumer.js";
import { ANY_METHOD } from "../route.js";
import {
  type HmacSignature,
  readDelivery,
  type WebhookDelivery,
} from "../triggers/trigger-source.js";
import {
  SLACK_REPLY,
  slackEventInbound,
  slackManagerInbound,
  slackManagerRefusal,
} from "./slack-agent-starts.js";
import { SlackBot, type SlackTeammate, type SlackWorkspaceBot } from "./slack-bot.js";
import {
  answeredAhead,
  chatAskStanding,
  itemWorkspace,
  SLACK_PICKS_ACTION,
  type SlackChoice,
  SlackChoiceSchema,
  type SlackPresser,
  slackAnswerer,
  slackFormValues,
  slackStepsOf,
} from "./slack-chat-asks.js";
import { redrawChatAskInSlack } from "./slack-chat-mirror.js";
import { SLACK_INBOUND } from "./slack-inbound-bounds.js";
import { agentHearing, HEARING, memberIn, type SlackPerson } from "./slack-member.js";
import { slackManagerReactionInbound, slackReactionInbound } from "./slack-reactions.js";
import { slackThreadBot } from "./slack-thread-bot.js";

const SLACK_EVENTS_PATH = "/api/slack/events";

const SLACK_MANAGER_ROUTE = {
  EVENTS: "/api/slack/managers/events",
  INTERACTIVITY: "/api/slack/managers/interactivity",
} as const;

const SLACK_MANAGER_AGENT_QUERY = "id";

const MAXIMUM_REQUEST_BYTES = 1024 * 1024;

const INTERACTION_FIELD = "payload";

const FORM_CONTENT_TYPE = "application/x-www-form-urlencoded";

const SLACK_APP_ENVIRONMENT = { SIGNING_SECRET: "SLACK_APP_SIGNING_SECRET" } as const;

const SLACK_SIGNATURE = {
  HEADER: "x-slack-signature",
  TIMESTAMP_HEADER: "x-slack-request-timestamp",
  VERSION: "v0",
  FRESH: Duration.minutes(5),
} as const;

const UNIX_SECONDS = /^\d{1,12}$/u;

const SLACK_REQUEST_TYPE = {
  BLOCK_ACTIONS: "block_actions",
  URL_VERIFICATION: "url_verification",
  EVENT_CALLBACK: "event_callback",
} as const;

const SLACK_LIFECYCLE_EVENT = {
  APP_UNINSTALLED: "app_uninstalled",
  TOKENS_REVOKED: "tokens_revoked",
} as const;

const SLACK_RETRY_HEADER = "x-slack-retry-num";

const BlockActionsSchema = Schema.Struct({
  type: Schema.Literal(SLACK_REQUEST_TYPE.BLOCK_ACTIONS),
  trigger_id: Schema.optionalKey(Schema.String),
  user: Schema.Struct({ id: Schema.String, team_id: Schema.optionalKey(Schema.String) }),
  team: Schema.optionalKey(Schema.NullOr(Schema.Struct({ id: Schema.String }))),
  container: Schema.optionalKey(
    Schema.Struct({
      channel_id: Schema.optionalKey(Schema.String),
      message_ts: Schema.optionalKey(Schema.String),
      thread_ts: Schema.optionalKey(Schema.String),
    }),
  ),
  actions: Schema.Array(
    Schema.Struct({ action_id: Schema.String, value: Schema.optionalKey(Schema.String) }),
  ),
  state: Schema.optionalKey(
    Schema.Struct({
      values: Schema.Record(
        Schema.String,
        Schema.Record(
          Schema.String,
          Schema.Struct({
            selected_options: Schema.optionalKey(
              Schema.Array(Schema.Struct({ value: Schema.String })),
            ),
            selected_option: Schema.optionalKey(
              Schema.NullOr(Schema.Struct({ value: Schema.String })),
            ),
            value: Schema.optionalKey(Schema.NullOr(Schema.String)),
          }),
        ),
      ),
    }),
  ),
});

type BlockActions = typeof BlockActionsSchema.Type;

const UrlVerificationSchema = Schema.Struct({
  type: Schema.Literal(SLACK_REQUEST_TYPE.URL_VERIFICATION),
  challenge: Schema.String,
});

const LifecycleEventSchema = Schema.Struct({
  type: Schema.Literal(SLACK_REQUEST_TYPE.EVENT_CALLBACK),
  team_id: Schema.String,
  api_app_id: Schema.String,
  event_time: Schema.Number,
  event: Schema.Struct({
    type: Schema.Literals(Object.values(SLACK_LIFECYCLE_EVENT)),
    tokens: Schema.optionalKey(
      Schema.Struct({ bot: Schema.optionalKey(Schema.Array(Schema.String)) }),
    ),
  }),
});

type LifecycleEvent = typeof LifecycleEventSchema.Type;

const SLACK_HMAC: HmacSignature = {
  source: WEBHOOK_PROVIDER.SLACK,
  header: SLACK_SIGNATURE.HEADER,
  encoding: "hex",
  prefix: `${SLACK_SIGNATURE.VERSION}=`,
  timestamp: {
    read: (request) => request.headers[SLACK_SIGNATURE.TIMESTAMP_HEADER],
    instant: (spelled) => (UNIX_SECONDS.test(spelled) ? Number(spelled) * 1000 : undefined),
    signedAhead: (spelled) => `${SLACK_SIGNATURE.VERSION}:${spelled}:`,
    tolerance: SLACK_SIGNATURE.FRESH,
  },
};

const signingSecret = Effect.map(
  Config.option(Config.Redacted(SLACK_APP_ENVIRONMENT.SIGNING_SECRET)),
  presentSecret,
).pipe(Effect.orElseSucceed(() => undefined));

function endsInstallation(lifecycle: LifecycleEvent): boolean {
  const { event } = lifecycle;

  if (event.type === SLACK_LIFECYCLE_EVENT.APP_UNINSTALLED) return true;

  return (event.tokens?.bot ?? []).length > 0;
}

const forgetManagerBot = /* @__PURE__ */ Effect.fnUntraced(function* (
  app: SlackManagerApp,
  lifecycle: LifecycleEvent,
) {
  if (lifecycle.api_app_id !== app.appId) return;
  yield* hostedStoreOrUnavailable(uninstallSlackManagerApp(app.agentId, app.appId));
});

const forgetTeam = /* @__PURE__ */ Effect.fnUntraced(function* (lifecycle: LifecycleEvent) {
  const happened = new Date((lifecycle.event_time + 1) * 1000);
  yield* hostedStoreOrUnavailable(
    deleteSlackTeamInstallations(lifecycle.team_id, lifecycle.api_app_id, happened),
  );
});

function requestPayload(
  contentType: string | undefined,
  body: Uint8Array,
): Effect.Effect<UnparsedWireValue, HostedRefusal> {
  if (!(contentType ?? "").startsWith(FORM_CONTENT_TYPE)) return parseJsonBytes(body);
  const field = new URLSearchParams(new TextDecoder().decode(body)).get(INTERACTION_FIELD);

  if (field === null) return Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return parseJsonBytes(new TextEncoder().encode(field));
}

function pressedChoice(
  press: BlockActions,
): { readonly choice: SlackChoice; readonly actionId: string } | undefined {
  for (const action of press.actions) {
    if (action.value === undefined) continue;
    const choice = Schema.decodeUnknownOption(SlackChoiceSchema)(action.value);

    if (Option.isSome(choice)) return { choice: choice.value, actionId: action.action_id };
  }

  return undefined;
}

function tickedPlaces(press: BlockActions): readonly number[] {
  const ticked = Object.values(press.state?.values ?? {}).flatMap(
    (block) => block[SLACK_PICKS_ACTION]?.selected_options ?? [],
  );

  return [...new Set(ticked.map(({ value }) => Number(value)))];
}

const pressedItem = /* @__PURE__ */ Effect.fnUntraced(function* (member: string, itemId: string) {
  const stored = yield* hostedStoreOrUnavailable(readInboxItem(yield* memberDb(member), itemId));

  return Option.isNone(stored) ? undefined : stored.value.item;
});

function askIn(item: InboxItem, askId: string) {
  const message = (item.thread ?? []).find((each) => each.id === askId);

  return message?.ask === undefined ? undefined : knownAsk(message.ask);
}

function sentTicks(item: InboxItem, choice: SlackChoice, press: BlockActions) {
  const ask = askIn(item, choice.ask);

  if (ask?.type !== INBOX_ASK.DO) return undefined;
  const drawn = slackStepsOf(ask, item.title).length;

  const draft = {
    ...EMPTY_INBOX_DRAFT,
    steps: tickedPlaces(press).filter((at) => at < drawn),
    press: choice.reply === INBOX_REPLY.ANSWERED ? undefined : choice.reply,
  };

  const answers = inboxThreadSend(item.thread ?? [], draft, true, true)?.answers;

  return answers?.ask === choice.ask ? answers : undefined;
}

interface PressNote {
  readonly note: string;
}

function sentForm(
  item: InboxItem,
  choice: SlackChoice,
  press: BlockActions,
): InboxAnswers | PressNote {
  const ask = askIn(item, choice.ask);

  if (ask?.type !== INBOX_ASK.ANSWER) return { note: PRESS_NOTE.RETRY };
  const thread = item.thread ?? [];

  const draft = {
    ...EMPTY_INBOX_DRAFT,
    values: slackFormValues(ask.fields ?? [], press.state?.values ?? {}),
  };

  const answers = inboxThreadSend(thread, draft)?.answers;

  if (answers?.ask === choice.ask) return answers;
  const missing = inboxMissing(thread, draft);

  return {
    note:
      missing?.kind === INBOX_MISSING.FIELD ? PRESS_NOTE.FILL_IN(missing.label) : PRESS_NOTE.RETRY,
  };
}

const pressedAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  member: string,
  choice: SlackChoice,
  press: BlockActions,
) {
  const item = yield* pressedItem(member, choice.item);

  if (item === undefined) return undefined;

  if (choice.reply === INBOX_REPLY.SUBMITTED) return sentForm(item, choice, press);

  if (choice.reply !== undefined) return sentTicks(item, choice, press);

  if (choice.choice !== undefined) {
    return { ask: choice.ask, reply: INBOX_REPLY.CHOSE, choices: [choice.choice] };
  }

  const ask = askIn(item, choice.ask);
  const options = ask?.type === INBOX_ASK.DECIDE ? ask.options : [];

  const choices = tickedPlaces(press).flatMap((place) => {
    const option = options[place];

    return option === undefined ? [] : [option.label];
  });

  return choices.length === 0 ? undefined : { ask: choice.ask, reply: INBOX_REPLY.CHOSE, choices };
});

const PRESS_NOTE = {
  SETTLED: "This ask is no longer open, so your tap didn't answer it.",
  RETRY: "This ask changed as you tapped, so your tap didn't answer it. Try again.",
  UNREACHABLE: `This ask can't be answered from Slack. Open it in ${PRODUCT_NAME}.`,
  NOTHING_PICKED: "Tick at least one option, then press Submit.",
  FILL_IN: (label: string) => `Fill in ${escapeHtmlText(label)}, then press Submit.`,
  NOT_YOURS: (name: string | undefined) =>
    `This ask waits on ${name === undefined ? "someone else" : escapeHtmlText(name)}, so your tap didn't answer it. Reply in the thread to add what you think.`,
} as const;

const managerAppPresser = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  organizationId: string,
  teamId: string,
  slackUserId: string,
) {
  const pressed = { teamId, slackUserId };

  const linked = yield* memberIn(bot, bot.userEmail(slackUserId), organizationId, pressed);

  if (Option.isSome(linked)) return { linked, teammate: undefined } satisfies SlackPresser;

  const card = yield* bot.teammate(slackUserId, teamId).pipe(
    Effect.tapError((failure) =>
      Effect.logWarning("a Slack teammate could not be read", failure.message),
    ),
    Effect.orElseSucceed(() => Option.none<SlackTeammate>()),
  );

  return {
    linked,
    teammate: Option.isNone(card) ? undefined : { slackUserId, card: card.value },
  } satisfies SlackPresser;
});

interface OwnAppPress {
  readonly agentId: string;
  readonly teamId: string | undefined;
}

const sharedBotPresser = (
  bot: SlackWorkspaceBot,
  organizationId: string,
  teamId: string,
  slackUserId: string,
) =>
  Effect.map(
    memberIn(bot, bot.userEmail(slackUserId), organizationId, { teamId, slackUserId }),
    (linked): SlackPresser => ({ linked, teammate: undefined }),
  );

const answerPress = /* @__PURE__ */ Effect.fnUntraced(function* (
  press: BlockActions,
  ownApp: OwnAppPress | undefined,
) {
  const pressed = pressedChoice(press);

  if (pressed === undefined) return;
  const { actionId } = pressed;
  const ask = yield* hostedStoreOrUnavailable(askOfAlias(pressed.choice.ask));
  const choice = { ...pressed.choice, ask };
  const place = yield* hostedStoreOrUnavailable(itemWorkspace(choice.item));

  if (Option.isNone(place)) return;
  const teamId = pressTeam(press);

  if (teamId === undefined) return;

  const { agentId } = place.value;

  if (ownApp !== undefined && (ownApp.agentId !== agentId || ownApp.teamId !== teamId)) return;
  const manager = yield* hostedStoreOrUnavailable(readChosenIdHolder(agentId));

  if (Option.isNone(manager)) return;
  const { organizationId } = manager.value;

  if (ownApp === undefined) {
    const workspaces = yield* hostedStoreOrUnavailable(slackTeamWorkspaces(teamId));

    if (!workspaces.includes(organizationId)) return;
  }

  const channel = press.container?.channel_id;
  const ts = press.container?.message_ts;

  const { bot, sharedThread } = yield* hostedStoreOrUnavailable(
    slackThreadBot(
      yield* SlackBot,
      manager.value,
      ts === undefined ? undefined : { channelId: channel, ts },
    ),
  );

  if (Option.isSome(sharedThread) !== (ownApp === undefined)) return;

  const tell = (text: string) =>
    channel === undefined
      ? Effect.void
      : Effect.asVoid(bot.whisper(channel, press.user.id, press.container?.thread_ts, text));

  const standing = yield* hostedStoreOrUnavailable(chatAskStanding(choice.item, choice.ask));

  if (Option.isNone(standing)) return yield* tell(PRESS_NOTE.UNREACHABLE);

  if (!standing.value.open) return yield* tell(PRESS_NOTE.SETTLED);

  const presser = yield* hostedStoreOrUnavailable(
    (ownApp === undefined ? sharedBotPresser : managerAppPresser)(
      bot,
      organizationId,
      teamId,
      press.user.id,
    ),
  );

  if (ownApp === undefined && Option.isNone(presser.linked)) {
    return yield* tell(SLACK_REPLY.NO_MEMBER);
  }

  const answerer = yield* hostedStoreOrUnavailable(slackAnswerer(choice.item, presser));

  if (Option.isNone(answerer)) return yield* tell(PRESS_NOTE.NOT_YOURS(standing.value.waitsOn));
  const { userId, heardFrom } = answerer.value;
  const answers = yield* pressedAnswer(userId, choice, press);

  if (answers === undefined) {
    return yield* tell(choice.reply === undefined ? PRESS_NOTE.NOTHING_PICKED : PRESS_NOTE.RETRY);
  }

  if ("note" in answers) return yield* tell(answers.note);

  const saving = answerAsMember(
    storeWriter({ tools: CODER_TOOL_SET }),
    yield* memberDb(userId),
    choice.item,
    {
      text: "",
      clientKey: press.trigger_id ?? actionId,
      attachments: [],
      answers,
      heardFrom,
    },
  ).pipe(
    Effect.catchIf(
      (refusal) => refusal.error === HOSTED_REFUSAL.NOT_FOUND.error,
      () => Effect.void,
    ),
  );

  const [, saved] = yield* Effect.all(
    [redrawChatAskInSlack(choice.item, answeredAhead(choice.ask)), Effect.exit(saving)],
    { concurrency: "unbounded" },
  );

  if (Exit.isSuccess(saved) && saved.value?.outcome === INBOX_ASK_ANSWER.TAKEN) return;
  yield* redrawChatAskInSlack(choice.item);
  const answered = yield* saved;

  if (answered?.outcome !== INBOX_ASK_ANSWER.NOT_OPEN) return;
  const after = yield* hostedStoreOrUnavailable(chatAskStanding(choice.item, choice.ask));

  yield* tell(Option.exists(after, ({ open }) => open) ? PRESS_NOTE.RETRY : PRESS_NOTE.SETTLED);
});

const RequestKeySchema = Schema.Struct({
  event_id: Schema.optionalKey(Schema.String),
  trigger_id: Schema.optionalKey(Schema.String),
});

const InboundMessageSchema = Schema.Struct({
  payload: WireValueSchema,
  retried: Schema.Boolean,
  manager: Schema.optionalKey(Schema.String),
  managerTeam: Schema.optionalKey(Schema.String),
});

type InboundMessage = typeof InboundMessageSchema.Type;

function requestKey(payload: UnparsedWireValue): string | undefined {
  const read = readDelivery(RequestKeySchema, payload);

  return Result.isSuccess(read) ? (read.success.event_id ?? read.success.trigger_id) : undefined;
}

const PersonEventSchema = Schema.Struct({
  team_id: Schema.String,
  event: Schema.Struct({
    user: Schema.optionalKey(Schema.String),
    message: Schema.optionalKey(Schema.Struct({ user: Schema.optionalKey(Schema.String) })),
  }),
});

function pressTeam(press: BlockActions): string | undefined {
  return press.team?.id ?? press.user.team_id;
}

function slackPersonOf(payload: UnparsedWireValue): SlackPerson | undefined {
  const press = readDelivery(BlockActionsSchema, payload);

  if (Result.isSuccess(press)) {
    const teamId = pressTeam(press.success);

    return teamId === undefined ? undefined : { teamId, slackUserId: press.success.user.id };
  }

  const read = readDelivery(PersonEventSchema, payload);

  if (Result.isFailure(read)) return undefined;
  const { team_id: teamId, event } = read.success;
  const slackUserId = event.message?.user ?? event.user;

  return slackUserId === undefined ? undefined : { teamId, slackUserId };
}

function inboundOf(
  payload: UnparsedWireValue,
  retried: boolean,
  manager?: string,
  managerTeam?: string,
) {
  const { heard, work } = readInbound(payload, retried, manager, managerTeam);

  if (manager === undefined || work === undefined) return { heard, work };

  const hearing = hostedStoreOrUnavailable(agentHearing(manager, slackPersonOf(payload)));

  return {
    heard,
    work: Effect.flatMap(hearing, (found) =>
      found === HEARING.HEARD ? work : slackManagerRefusal(payload, manager, found),
    ),
  };
}

function readInbound(
  payload: UnparsedWireValue,
  retried: boolean,
  manager?: string,
  managerTeam?: string,
) {
  const press = readDelivery(BlockActionsSchema, payload);

  if (Result.isSuccess(press)) {
    return {
      heard: Effect.logInfo("A Slack request was heard", {
        kind: SLACK_REQUEST_TYPE.BLOCK_ACTIONS,
      }),
      work:
        pressedChoice(press.success) === undefined
          ? undefined
          : answerPress(
              press.success,
              manager === undefined ? undefined : { agentId: manager, teamId: managerTeam },
            ),
    };
  }

  if (manager !== undefined) {
    return (
      slackManagerReactionInbound(payload, retried, manager, managerTeam) ??
      slackManagerInbound(payload, retried, manager)
    );
  }

  return slackReactionInbound(payload, retried) ?? slackEventInbound(payload, retried);
}

const REFUSAL_STATUS: ReadonlyMap<string, number> = new Map(Object.entries(HOSTED_REFUSAL_STATUS));

const RefusalSchema = Schema.Struct({ error: Schema.String });

function settledRefusal(error: string): boolean {
  const status = REFUSAL_STATUS.get(error);

  return (
    status !== undefined &&
    status < HOSTED_HTTP_STATUS.INTERNAL_ERROR &&
    status !== HOSTED_HTTP_STATUS.TOO_MANY_REQUESTS
  );
}

const actOnInbound = (message: InboundMessage) =>
  Effect.suspend(
    () =>
      inboundOf(message.payload, message.retried, message.manager, message.managerTeam).work ??
      Effect.void,
  );

type InboundServices = Effect.Services<ReturnType<typeof actOnInbound>>;

const handInProcess = (message: InboundMessage) =>
  afterResponse(
    "a Slack request",
    actOnInbound(message).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("a Slack request was not acted on", { failure: causeKind(cause) }),
      ),
    ),
  );

const handToQueue = (message: InboundMessage, deliveryId: string) =>
  Effect.tryPromise(() =>
    send(SLACK_INBOUND.TOPIC, message, {
      idempotencyKey: deliveryId,
      retentionSeconds: Math.ceil(Duration.toSeconds(SLACK_INBOUND.RETAINED)),
    }),
  ).pipe(
    Effect.timeout(SLACK_INBOUND.PUBLISH_WAIT),
    Effect.asVoid,
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );

interface SlackInboundService {
  readonly takesRetries: boolean;
  readonly hand: (
    message: InboundMessage,
    deliveryId: string,
  ) => Effect.Effect<void, HostedRefusal, InboundServices>;
}

const SlackInbound = Context.Reference<SlackInboundService>("@repo/service/SlackInbound", {
  defaultValue: () => ({ takesRetries: false, hand: handInProcess }),
});

export const slackInboundFromEnvironment = Layer.effect(
  SlackInbound,
  Effect.map(
    Config.option(Config.String(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT)),
    (deployment): SlackInboundService =>
      Option.exists(
        deployment,
        (named) =>
          named === DEPLOYMENT_ENVIRONMENT.PRODUCTION || named === DEPLOYMENT_ENVIRONMENT.PREVIEW,
      )
        ? { takesRetries: true, hand: handToQueue }
        : { takesRetries: false, hand: handInProcess },
  ).pipe(
    Effect.provideServiceEffect(
      ConfigProvider.ConfigProvider,
      Effect.sync(() => ConfigProvider.fromEnv()),
    ),
  ),
);

export function slackInboundHandler(
  services: Context.Context<InboundServices>,
): (request: Request) => Promise<Response> {
  return queueConsumer(
    services,
    SLACK_INBOUND.TOPIC,
    (message) =>
      Effect.gen(function* () {
        const decoded = yield* Effect.option(
          Schema.decodeUnknownEffect(InboundMessageSchema)(message),
        );

        if (Option.isNone(decoded)) {
          yield* Effect.logError("a slack-inbound message did not decode; it is dropped");

          return QUEUE_UNDECODABLE;
        }

        yield* actOnInbound(decoded.value).pipe(
          Effect.catch((failure) => {
            const refusal = Schema.decodeUnknownOption(RefusalSchema)(failure);

            return Option.isSome(refusal) && settledRefusal(refusal.value.error)
              ? Effect.logWarning("a Slack request was refused; it is not acted on again", {
                  refusal: refusal.value.error,
                })
              : Effect.fail(failure);
          }),
          Effect.tapCause((cause) =>
            Effect.logWarning("a Slack request will be acted on again", {
              failure: causeKind(cause),
            }),
          ),
        );

        return QUEUE_ACKNOWLEDGED;
      }),
    SLACK_INBOUND.FAILED_AGAIN,
  );
}

function urlCheck(payload: UnparsedWireValue, heard: string) {
  const check = readDelivery(UrlVerificationSchema, payload);

  return Result.isFailure(check)
    ? Effect.undefined
    : Effect.as(
        Effect.logInfo(heard, { kind: SLACK_REQUEST_TYPE.URL_VERIFICATION }),
        hostedJsonResponse(200, { challenge: check.success.challenge }),
      );
}

const SLACK_SOURCE = {
  signature: SLACK_HMAC,
  maximumBytes: MAXIMUM_REQUEST_BYTES,
  retryHeader: SLACK_RETRY_HEADER,
  parse: ({ headers }, body) => requestPayload(headers["content-type"], body),
  deliveryId: (_request, payload) => requestKey(payload),
} as const satisfies Partial<WebhookSource<WebhookCredential, never>>;

const handedInbound = Effect.fnUntraced(function* (
  { id, headers, payload }: WebhookDelivery,
  app?: SlackManagerApp,
) {
  const inbound = yield* SlackInbound;
  const retried = headers[SLACK_RETRY_HEADER] !== undefined && !inbound.takesRetries;
  const heard = inboundOf(payload, retried, app?.agentId, app?.teamId);
  yield* heard.heard;

  if (heard.work !== undefined) {
    yield* inbound.hand(
      {
        payload: payload ?? null,
        retried,
        ...(app === undefined ? undefined : { manager: app.agentId, managerTeam: app.teamId }),
      },
      id,
    );
  }

  return hostedJsonResponse(200, {});
});

const actOnEvent = Effect.fnUntraced(function* (delivery: WebhookDelivery) {
  const checked = yield* urlCheck(delivery.payload, "A Slack request was heard");

  if (checked !== undefined) return checked;
  const lifecycle = readDelivery(LifecycleEventSchema, delivery.payload);

  if (Result.isFailure(lifecycle)) return yield* handedInbound(delivery);
  yield* Effect.logInfo("A Slack request was heard", { kind: lifecycle.success.event.type });

  if (endsInstallation(lifecycle.success)) yield* forgetTeam(lifecycle.success);

  return hostedJsonResponse(200, {});
});

const eventsEndpoint = webhookIngress({
  ...SLACK_SOURCE,
  credential: () =>
    Effect.flatMap(signingSecret, (secret) =>
      secret === undefined ? Effect.fail(HOSTED_REFUSAL.UNAVAILABLE) : Effect.succeed({ secret }),
    ),
  refusedWarning: "A Slack request was refused: its signature did not hold",
  handle: actOnEvent,
}).pipe(Effect.withSpan("web/slackEventsEndpoint"));

const managerAgentId = (request: HttpServerRequest.HttpServerRequest) => {
  const url = HttpServerRequest.toURL(request);

  const spelled = Option.match(url, {
    onNone: () => "",
    onSome: (found) => found.searchParams.get(SLACK_MANAGER_AGENT_QUERY) ?? "",
  });

  return Result.getSuccess(readDelivery(wireUuidSchema, unparsedWire(spelled)));
};

const managerCredential = Effect.fnUntraced(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const agentId = managerAgentId(request);

  if (Option.isNone(agentId)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const ring = yield* hostedKeyRing;
  const app = yield* hostedStoreOrUnavailable(slackManagerAppByAgentId(ring, agentId.value));

  if (Option.isNone(app)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { secret: app.value.signingSecret, app: app.value };
});

const MANAGER_SOURCE = {
  ...SLACK_SOURCE,
  credential: managerCredential,
  refusedWarning: "A Manager's Slack request was refused: its signature did not hold",
} as const;

const managerEventsEndpoint = webhookIngress({
  ...MANAGER_SOURCE,
  unsignedHandshake: (request, body) =>
    Option.isNone(managerAgentId(request))
      ? Effect.undefined
      : requestPayload(request.headers["content-type"], body).pipe(
          Effect.flatMap((payload) => urlCheck(payload, "A Manager's Slack request was heard")),
          Effect.orElseSucceed(() => undefined),
        ),
  handle: Effect.fnUntraced(function* (delivery: WebhookDelivery, { app }) {
    const lifecycle = readDelivery(LifecycleEventSchema, delivery.payload);

    if (Result.isFailure(lifecycle)) return yield* handedInbound(delivery, app);
    yield* Effect.logInfo("A Manager's Slack request was heard", {
      kind: lifecycle.success.event.type,
    });

    if (endsInstallation(lifecycle.success)) yield* forgetManagerBot(app, lifecycle.success);

    return hostedJsonResponse(200, {});
  }),
}).pipe(Effect.withSpan("web/slackManagerEventsEndpoint"));

const managerInteractivityEndpoint = webhookIngress({
  ...MANAGER_SOURCE,
  handle: (delivery, { app }) => handedInbound(delivery, app),
}).pipe(Effect.withSpan("web/slackManagerInteractivityEndpoint"));

export const slackManagerEventsApp = Layer.mergeAll(
  HttpRouter.add(ANY_METHOD, SLACK_MANAGER_ROUTE.EVENTS, hostedRefusing(managerEventsEndpoint)),
  HttpRouter.add(
    ANY_METHOD,
    SLACK_MANAGER_ROUTE.INTERACTIVITY,
    hostedRefusing(managerInteractivityEndpoint),
  ),
  hostedNotFoundRoute,
);

export const slackEventsApp = Layer.mergeAll(
  HttpRouter.add(ANY_METHOD, SLACK_EVENTS_PATH, hostedRefusing(eventsEndpoint)),
  hostedNotFoundRoute,
);
