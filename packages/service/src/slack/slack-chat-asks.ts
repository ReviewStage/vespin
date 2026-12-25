import { randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { slackChatMessage } from "@repo/database/schemas/slack-installation";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { answerPicksNothing, type InboxDoAsk } from "@repo/features/inbox-list-model";
import {
  answeredAsk,
  answerWords,
  BOOLEAN_ANSWER,
  booleanOfAnswer,
  fieldValueWords,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_BOUNDS,
  INBOX_FIELD,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxAskStatus,
  type InboxField,
  type InboxFieldValue,
  type InboxFormValue,
  type InboxItem,
  type InboxMessage,
  type InboxReadAsk,
  type InboxSetupAsk,
  inboxWaitsOn,
  knownAsk,
  SETUP_CARD,
  type SetupCard,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SETUP_CARD_WORDS, setupAskCard, setupThreadCard } from "@repo/features/setup-card-model";
import { settingPlaceOf } from "@repo/settings/setting-tiers";
import { settingsViewNamed } from "@repo/settings/settings-views";
import { and, desc, eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  agentInboxItemOfKey,
  inboxItemWaitsOn,
  inboxItemWaitsOnOf,
  readInboxItem,
} from "../inbox/inbox-store.js";
import type { HeardFrom } from "../inbox/member-answer.js";
import type { SlackBlock, SlackTeammate } from "./slack-bot.js";
import { slackClipped, slackMarkdownBlock } from "./slack-markdown.js";

const DETAIL_CHARS = 2_000;

const ANSWERED_LINE = "Answered";

const PICKED_MARK = "✓";

const OPTION_GAP = "\u2003";

const SLACK_TEXT_BOUND = { BUTTON: 75, OPTION: 75 } as const;

const SLACK_CHECKBOXES_PER_GROUP = 10;

const MRKDWN_MARKUP = /[*_`~]/g;

const ZERO_WIDTH = "\u200B";

const UNPICKED_PAD = "\u2002\u2002";

type TickOption = {
  readonly text: { readonly type: "plain_text"; readonly text: string };
  readonly value: string;
  readonly description?: { readonly type: "plain_text"; readonly text: string };
};

const RECOMMENDED_NOTE = " · Recommended";

const SUBMIT_LABEL = "Submit";

const CHOOSE_LABEL = "Choose";

export const SLACK_PICKS_ACTION = "picks";

const SLACK_FIELD_ACTION = "field";

const SLACK_MESSAGE_BLOCKS = 50;

const BLOCKS_BESIDE_FIELDS = 4;

const SLACK_DO_REPLIES = [
  INBOX_REPLY.DONE,
  INBOX_REPLY.NOT_DONE,
  INBOX_REPLY.ANSWERED,
  INBOX_REPLY.SUBMITTED,
] as const;

const SEND_LABEL = "Send";

const SETTLED_LINE = {
  [INBOX_ASK_STATUS.ANSWERED]: `Answered in ${PRODUCT_NAME}`,
  [INBOX_ASK_STATUS.WITHDRAWN]: "Withdrawn",
  [INBOX_ASK_STATUS.REPLACED]: "Replaced by a newer ask",
} as const;

export const SlackChoiceSchema = Schema.fromJsonString(
  Schema.Struct({
    item: Schema.String,
    ask: Schema.String,
    choice: Schema.optionalKey(Schema.String),
    reply: Schema.optionalKey(Schema.Literals(SLACK_DO_REPLIES)),
  }),
);

export type SlackChoice = typeof SlackChoiceSchema.Type;

export interface SlackPresser {
  readonly linked: Option.Option<string>;
  readonly teammate: { readonly slackUserId: string; readonly card: SlackTeammate } | undefined;
}

export interface SlackAnswerer {
  readonly userId: string;
  readonly heardFrom: HeardFrom | undefined;
}

export interface ChatAsk {
  readonly item: InboxItem;
}

export interface ChatAskPlace {
  readonly link: string | undefined;
  readonly workspace: string | undefined;
}

interface AskControls {
  readonly blocks: readonly SlackBlock[];
  readonly buttons: readonly SlackBlock[];
}

const NO_CONTROLS: AskControls = { blocks: [], buttons: [] };

const SETUP_BUTTON_WORDS: Partial<Record<SetupCard, (ask: InboxSetupAsk) => string>> = {
  [SETUP_CARD.CONNECT]: (ask) => ask.title,
  [SETUP_CARD.HAND_OFF]: () => SETUP_CARD_WORDS.SETTINGS,
};

function setupSettingsLink(key: string, workspace: string): string | undefined {
  const place = settingPlaceOf(key)?.link;
  const page = place?.page ?? settingsViewNamed(key);

  if (page === undefined) return undefined;
  const sub = place?.sub === undefined ? undefined : { sub: place.sub };

  return linkOf({ kind: LINK_DESTINATION.SETTINGS, page, ...sub }, workspace);
}

function setupControls(ask: InboxSetupAsk, workspace: string | undefined): AskControls {
  const words = SETUP_BUTTON_WORDS[ask.card];
  const url = workspace === undefined ? undefined : setupSettingsLink(ask.key, workspace);

  if (words === undefined || url === undefined) return NO_CONTROLS;

  const button = {
    type: "button",
    text: { type: "plain_text", text: slackClipped(words(ask), SLACK_TEXT_BOUND.BUTTON) },
    action_id: randomUUID(),
    url,
    style: "primary",
  };

  return { blocks: [], buttons: [button] };
}

function tickBlocks(options: readonly TickOption[]): readonly SlackBlock[] {
  const groups = Array.from(
    { length: Math.ceil(options.length / SLACK_CHECKBOXES_PER_GROUP) },
    (_, at) =>
      options.slice(at * SLACK_CHECKBOXES_PER_GROUP, (at + 1) * SLACK_CHECKBOXES_PER_GROUP),
  );

  return groups.map((group) => ({
    type: "actions",
    elements: [{ type: "checkboxes", action_id: SLACK_PICKS_ACTION, options: group }],
  }));
}

function stepTick(text: string, at: number): TickOption {
  return { text: { type: "plain_text", text }, value: String(at) };
}

export function slackStepsOf(ask: Pick<InboxDoAsk, "steps">, title: string): readonly string[] {
  return ask.steps.length > 0 ? ask.steps : [title];
}

function stepBlocks(steps: readonly string[]): readonly SlackBlock[] {
  if (steps.every((step) => step.length <= SLACK_TEXT_BOUND.OPTION)) {
    return tickBlocks(steps.map(stepTick));
  }

  return [
    ...boundedSections(steps.map((step, at) => `${at + 1}. ${slackMrkdwnLiteral(step)}`)),
    ...tickBlocks(steps.map((_, at) => stepTick(`Step ${at + 1}`, at))),
  ];
}

function doControls(itemId: string, askId: string, steps: readonly string[]): AskControls {
  return {
    blocks: stepBlocks(steps),
    buttons: [
      {
        type: "button",
        text: { type: "plain_text", text: SEND_LABEL },
        action_id: randomUUID(),
        value: Schema.encodeSync(SlackChoiceSchema)({
          item: itemId,
          ask: askId,
          reply: INBOX_REPLY.ANSWERED,
        }),
        style: "primary",
      },
    ],
  };
}

function plainText(text: string) {
  return { type: "plain_text", text };
}

function noted(label: string, recommended: string | undefined): string {
  const note = label === recommended ? RECOMMENDED_NOTE : "";

  return `${slackClipped(label, SLACK_TEXT_BOUND.OPTION - note.length)}${note}`;
}

function pickElement(
  type: "static_select" | "radio_buttons",
  labels: readonly string[],
  recommended: string | undefined,
): SlackBlock {
  const options = labels.map((label, at) => ({
    text: plainText(noted(label, recommended)),
    value: String(at),
  }));

  const initial = recommended === undefined ? undefined : options[labels.indexOf(recommended)];

  return {
    type,
    action_id: SLACK_FIELD_ACTION,
    options,
    ...(initial === undefined ? undefined : { initial_option: initial }),
  };
}

const BOOLEAN_LABELS = Object.values(BOOLEAN_ANSWER);

function fieldElement(field: InboxField): SlackBlock {
  const options = field.options ?? [];

  if (field.type === INBOX_FIELD.SELECT && options.length > 0) {
    return pickElement("static_select", options, field.recommended);
  }

  if (field.type === INBOX_FIELD.BOOLEAN) {
    return pickElement("radio_buttons", BOOLEAN_LABELS, field.recommended);
  }

  if (field.type === INBOX_FIELD.NUMBER) {
    return { type: "number_input", is_decimal_allowed: true, action_id: SLACK_FIELD_ACTION };
  }

  return {
    type: "plain_text_input",
    action_id: SLACK_FIELD_ACTION,
    multiline: true,
    max_length: INBOX_BOUNDS.MAX_FIELD_VALUE_CHARS,
  };
}

function formControls(itemId: string, askId: string, fields: readonly InboxField[]): AskControls {
  const blocks = fields.map((field, at) => ({
    type: "input",
    block_id: String(at),
    optional: field.required !== true,
    label: plainText(field.label),
    element: fieldElement(field),
  }));

  const submit = {
    type: "button",
    text: plainText(SUBMIT_LABEL),
    action_id: randomUUID(),
    value: Schema.encodeSync(SlackChoiceSchema)({
      item: itemId,
      ask: askId,
      reply: INBOX_REPLY.SUBMITTED,
    }),
    style: "primary",
  };

  return { blocks, buttons: [submit] };
}

function formFits(fields: readonly InboxField[]): boolean {
  return fields.length + BLOCKS_BESIDE_FIELDS <= SLACK_MESSAGE_BLOCKS;
}

interface SlackFieldState {
  readonly selected_option?: { readonly value: string } | null | undefined;
  readonly value?: string | null | undefined;
}

function pickedLabel(labels: readonly string[], state: SlackFieldState): string | undefined {
  const at = state.selected_option?.value;

  return at === undefined ? undefined : labels[Number(at)];
}

function slackFieldValue(field: InboxField, state: SlackFieldState): InboxFieldValue | undefined {
  const options = field.options ?? [];

  if (field.type === INBOX_FIELD.SELECT && options.length > 0) return pickedLabel(options, state);

  if (field.type === INBOX_FIELD.BOOLEAN) {
    const picked = BOOLEAN_LABELS.find((label) => label === pickedLabel(BOOLEAN_LABELS, state));

    return picked === undefined ? undefined : booleanOfAnswer(picked);
  }

  const typed = state.value ?? undefined;

  if (typed === undefined || field.type !== INBOX_FIELD.NUMBER) return typed;
  const number = Number(typed);

  return typed.trim() === "" || !Number.isFinite(number) ? undefined : number;
}

export function slackFormValues(
  fields: readonly InboxField[],
  state: Readonly<Record<string, Readonly<Record<string, SlackFieldState>>>>,
): readonly InboxFormValue[] {
  return fields.flatMap((field, at) => {
    const held = state[String(at)]?.[SLACK_FIELD_ACTION];
    const value = held === undefined ? undefined : slackFieldValue(field, held);

    return value === undefined ? [] : [{ label: field.label, value }];
  });
}

function askControls(
  item: InboxItem,
  message: { readonly id: string; readonly ask?: InboxReadAsk | undefined },
  workspace: string | undefined,
): AskControls {
  const itemId = item.id;

  if (message.ask === undefined || message.ask.status !== INBOX_ASK_STATUS.OPEN) {
    return NO_CONTROLS;
  }

  const ask = knownAsk(message.ask);

  if (ask?.type === INBOX_ASK.SETUP) return setupControls(ask, workspace);

  if (ask?.type === INBOX_ASK.DO) {
    return doControls(itemId, message.id, slackStepsOf(ask, item.title));
  }

  if (ask?.type === INBOX_ASK.ANSWER) {
    const fields = ask.fields ?? [];

    return fields.length > 0 && formFits(fields)
      ? formControls(itemId, message.id, fields)
      : NO_CONTROLS;
  }

  if (ask?.type !== INBOX_ASK.DECIDE) return NO_CONTROLS;

  const recommended = new Set([
    ...(ask.recommended === undefined ? [] : [ask.recommended]),
    ...(ask.recommendations ?? []),
  ]);

  const value = (choice?: string) =>
    Schema.encodeSync(SlackChoiceSchema)({
      item: itemId,
      ask: message.id,
      ...(choice === undefined ? undefined : { choice }),
    });

  const button = (label: string, text: string) => ({
    type: "button",
    text: { type: "plain_text", text },
    action_id: randomUUID(),
    value: value(label),
    ...(recommended.has(label) ? { style: "primary" } : undefined),
  });

  const noteOf = (label: string) => (recommended.has(label) ? RECOMMENDED_NOTE : "");

  if (ask.multiple !== true && !ask.options.some(({ detail }) => detailOf(detail) !== undefined)) {
    const buttons = ask.options.map(({ label }) => {
      const note = noteOf(label);

      return button(label, `${slackClipped(label, SLACK_TEXT_BOUND.BUTTON - note.length)}${note}`);
    });

    return { blocks: [], buttons };
  }

  if (ask.multiple !== true) {
    const blocks = ask.options.map(({ label, detail }) => {
      const words = detailOf(detail);
      const head = `*${slackMrkdwnLiteral(label)}*${noteOf(label)}`;

      return {
        type: "section",
        text: {
          type: "mrkdwn",
          text: slackClipped(
            words === undefined ? head : `${head}\n${slackLiteral(words)}`,
            DETAIL_CHARS,
          ),
        },
        accessory: button(label, CHOOSE_LABEL),
      };
    });

    return { blocks, buttons: [] };
  }

  const options = ask.options.map(({ label, detail }, index): TickOption => {
    const note = noteOf(label);
    const text = `${slackClipped(label, SLACK_TEXT_BOUND.OPTION - note.length)}${note}`;
    const words = detailOf(detail);

    return {
      text: { type: "plain_text", text },
      value: String(index),
      ...(words === undefined
        ? undefined
        : {
            description: { type: "plain_text", text: slackClipped(words, SLACK_TEXT_BOUND.OPTION) },
          }),
    };
  });

  return {
    blocks: tickBlocks(options),
    buttons: [
      {
        type: "button",
        text: { type: "plain_text", text: SUBMIT_LABEL },
        action_id: randomUUID(),
        value: value(),
        style: "primary",
      },
    ],
  };
}

const findItemPlace = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ agentId: Schema.String, organizationId: Schema.String }),
  execute: (itemId) =>
    Database.use((db) =>
      db
        .select({ agentId: inboxItem.agentId, organizationId: inboxItem.organizationId })
        .from(inboxItem)
        .where(eq(inboxItem.id, itemId)),
    ),
});

export function itemWorkspace(
  itemId: string,
): Effect.Effect<
  Option.Option<{ readonly agentId: string; readonly organizationId: string }>,
  StoreFailure,
  DatabaseServices
> {
  return findItemPlace(itemId);
}

const findOpenChatAskInThread = SqlSchema.findOneOption({
  Request: Schema.Struct({
    agentId: Schema.String,
    channelId: Schema.String,
    root: Schema.String,
    before: Schema.String,
  }),
  Result: Schema.Struct({ itemId: Schema.String }),
  execute: ({ agentId, channelId, root, before }) =>
    Database.use((db) =>
      db
        .select({ itemId: inboxItem.id })
        .from(inboxItem)
        .innerJoin(
          slackChatMessage,
          and(
            eq(slackChatMessage.agentId, inboxItem.agentId),
            eq(slackChatMessage.chatId, inboxItem.key),
          ),
        )
        .innerJoin(
          inboxMessage,
          and(eq(inboxMessage.agentId, inboxItem.agentId), eq(inboxMessage.chatId, inboxItem.key)),
        )
        .where(
          and(
            eq(inboxItem.agentId, agentId),
            eq(inboxItem.status, INBOX_STATUS.OPEN),
            eq(slackChatMessage.channelId, channelId),
            sql`coalesce(${inboxMessage.threadRoot}, ${inboxMessage.chatId}) = ${root}`,
            sql`${slackChatMessage.ts}::numeric < ${before}::numeric`,
          ),
        )
        .orderBy(desc(inboxItem.postedAt))
        .limit(1),
    ),
});

function settledLine(status: InboxAskStatus | undefined): string {
  return status === undefined || status === INBOX_ASK_STATUS.OPEN
    ? `No longer open in ${PRODUCT_NAME}`
    : SETTLED_LINE[status];
}

function teammateHeard(teammate: NonNullable<SlackPresser["teammate"]>): HeardFrom {
  const { name, avatar } = teammate.card;

  return {
    sender: { kind: MESSAGE_SENDER.SLACK, name },
    slackAuthor: { name, ...(avatar === undefined ? undefined : { picture: avatar }) },
    lead: `${name} (Slack user \`${teammate.slackUserId}\`), a member of this Slack workspace with no ${PRODUCT_NAME} account, whose work runs as yours, answered this in Slack.`,
  };
}

function slackLiteral(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function slackMrkdwnLiteral(text: string): string {
  return slackLiteral(text).replace(MRKDWN_MARKUP, (mark) => `${ZERO_WIDTH}${mark}${ZERO_WIDTH}`);
}

function mrkdwnSection(text: string): SlackBlock {
  return { type: "section", text: { type: "mrkdwn", text } };
}

function boundedSections(lines: readonly string[]): readonly SlackBlock[] {
  const chunks: string[][] = [];

  for (const line of lines) {
    const last = chunks.at(-1);

    if (last !== undefined && [...last, line].join("\n").length <= DETAIL_CHARS) last.push(line);
    else chunks.push([line]);
  }

  return chunks.map((chunk) => mrkdwnSection(slackClipped(chunk.join("\n"), DETAIL_CHARS)));
}

function markedHead(label: string, picked: boolean): string {
  const words = slackMrkdwnLiteral(label);

  return picked ? `${PICKED_MARK} *${words}*` : `${UNPICKED_PAD}~${words}~`;
}

function markedRow(label: string, detail: string | undefined, picked: boolean): string {
  const words = detailOf(detail);
  const head = markedHead(label, picked);

  if (words === undefined) return head;

  const lines = slackMrkdwnLiteral(words)
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => `${UNPICKED_PAD}${picked ? line : `~${line.trim()}~`}`);

  return [head, ...lines].join("\n");
}

function detailOf(detail: string | undefined): string | undefined {
  return detail === undefined || detail.trim() === "" ? undefined : detail.trim();
}

function contextBlock(line: string | undefined, link: string | undefined): readonly SlackBlock[] {
  const opener = link === undefined ? [] : [`<${link}|Open in ${PRODUCT_NAME}>`];
  const parts = [...(line === undefined ? [] : [slackLiteral(line)]), ...opener];

  return parts.length === 0
    ? []
    : [{ type: "context", elements: [{ type: "mrkdwn", text: parts.join(" · ") }] }];
}

function waitingLine(item: InboxItem): string | undefined {
  const name = inboxWaitsOn(item)?.name;

  return name === undefined ? undefined : `Waiting on ${name}`;
}

function fieldLine(field: InboxField): string {
  const options = field.type === INBOX_FIELD.BOOLEAN ? BOOLEAN_LABELS : (field.options ?? []);

  const marked = options.map((label) =>
    label === field.recommended ? `**${label}**${RECOMMENDED_NOTE}` : label,
  );

  return options.length === 0 ? `• ${field.label}` : `• ${field.label}: ${marked.join(" / ")}`;
}

function askDetailLines(ask: InboxReadAsk): readonly string[] {
  const known = knownAsk(ask);

  if (known?.type === INBOX_ASK.DO) return known.steps.map((step, at) => `${at + 1}. ${step}`);

  if (known?.type === INBOX_ASK.ANSWER) return (known.fields ?? []).map(fieldLine);

  return [];
}

function askMessageOf(item: InboxItem): InboxMessage | undefined {
  return (item.thread ?? []).findLast((message) => message.ask !== undefined);
}

function answerStampLine(ask: InboxReadAsk, answers: InboxAnswers): readonly SlackBlock[] {
  const known = knownAsk(ask);
  const picked = (answers.choices ?? []).length > 0 || (answers.steps ?? []).length > 0;
  const shown = known?.type === INBOX_ASK.DECIDE || known?.type === INBOX_ASK.DO;

  const drawnByPicks =
    shown &&
    picked &&
    (answers.reply === INBOX_REPLY.CHOSE || answers.reply === INBOX_REPLY.ANSWERED);

  if (drawnByPicks || answerPicksNothing(answers)) return [];

  return contextBlock(answerWords(answeredAsk(ask, answers)), undefined);
}

function heldBlocks(ask: InboxReadAsk, answers: InboxAnswers): readonly SlackBlock[] {
  const known = knownAsk(ask);

  if (known?.type === INBOX_ASK.DECIDE) {
    const chosen = new Set(answers.choices ?? []);
    const detailed = known.options.some(({ detail }) => detailOf(detail) !== undefined);

    if (known.multiple === true) {
      return boundedSections(
        known.options.map(({ label, detail }) => markedRow(label, detail, chosen.has(label))),
      );
    }

    if (detailed) {
      return known.options.map(({ label, detail }) =>
        mrkdwnSection(slackClipped(markedRow(label, detail, chosen.has(label)), DETAIL_CHARS)),
      );
    }

    return boundedSections([
      known.options
        .map(({ label }) => markedHead(label, chosen.has(label)).trimStart())
        .join(OPTION_GAP),
    ]);
  }

  if (known?.type === INBOX_ASK.DO && known.steps.length > 0) {
    const ticked = new Set(answers.steps ?? []);

    if (ticked.size === 0)
      return [slackMarkdownBlock(askDetailLines(ask).join("\n"), DETAIL_CHARS)];

    return boundedSections(known.steps.map((step, at) => markedHead(step, ticked.has(at))));
  }

  if (known?.type === INBOX_ASK.ANSWER) {
    const values = new Map((answers.values ?? []).map(({ label, value }) => [label, value]));

    return boundedSections(
      (known.fields ?? []).map(({ label }) => {
        const value = values.get(label);

        return value === undefined
          ? markedHead(label, false)
          : `${markedHead(label, true)}: ${slackMrkdwnLiteral(fieldValueWords(value))}`;
      }),
    );
  }

  return [];
}

export function chatAnswerBlocks(ask: InboxReadAsk, answers: InboxAnswers): readonly SlackBlock[] {
  return [...heldBlocks(ask, answers), ...answerStampLine(ask, answers)];
}

export function slackAnswerer(
  itemId: string,
  presser: SlackPresser,
): Effect.Effect<Option.Option<SlackAnswerer>, StoreFailure, DatabaseServices> {
  return Effect.map(
    inboxItemWaitsOnOf(itemId),
    Option.flatMap(({ waitsOn, owner }): Option.Option<SlackAnswerer> => {
      if (Option.isSome(presser.linked)) {
        return presser.linked.value === waitsOn
          ? Option.some({ userId: waitsOn, heardFrom: undefined })
          : Option.none();
      }

      if (presser.teammate === undefined || waitsOn !== owner) return Option.none();

      return Option.some({ userId: owner, heardFrom: teammateHeard(presser.teammate) });
    }),
  );
}

export interface ChatAskStanding {
  readonly open: boolean;
  readonly waitsOn: string | undefined;
}

export function chatAskStanding(
  itemId: string,
  askId: string,
): Effect.Effect<Option.Option<ChatAskStanding>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const waitsOn = yield* inboxItemWaitsOn(itemId);

    if (Option.isNone(waitsOn)) return Option.none();
    const stored = yield* readInboxItem(yield* memberDb(waitsOn.value), itemId);

    return Option.map(stored, ({ item }) => {
      const asked = (item.thread ?? []).find((message) => message.id === askId);

      return {
        open: asked?.ask?.status === INBOX_ASK_STATUS.OPEN,
        waitsOn: inboxWaitsOn(item)?.name,
      };
    });
  });
}

export function openChatAskInSlackThread(
  agentId: string,
  at: { readonly channelId: string; readonly root: string; readonly before: string },
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.map(
    findOpenChatAskInThread({ agentId, ...at }),
    Option.map((row) => row.itemId),
  );
}

export function chatAskOf(
  manager: { readonly userId: string; readonly id: string },
  messageId: string,
): Effect.Effect<Option.Option<ChatAsk>, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const found = yield* agentInboxItemOfKey(
      { userId: manager.userId, agentId: manager.id },
      messageId,
    );

    const asked = Option.isSome(found) ? askMessageOf(found.value) : undefined;

    if (Option.isNone(found) || asked === undefined) return Option.none();

    return Option.some({ item: found.value });
  });
}

export function chatAskSettled(
  manager: { readonly userId: string; readonly id: string },
  messageId: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(
    chatAskOf(manager, messageId),
    Option.exists(({ item }) => askMessageOf(item)?.ask?.status !== INBOX_ASK_STATUS.OPEN),
  );
}

export function answeredAhead(askId: string): (chatAsk: ChatAsk) => ChatAsk {
  return ({ item }) => ({
    item: {
      ...item,
      thread: (item.thread ?? []).map((message) =>
        message.id === askId && message.ask?.status === INBOX_ASK_STATUS.OPEN
          ? { ...message, ask: { ...message.ask, status: INBOX_ASK_STATUS.ANSWERED } }
          : message,
      ),
    },
  });
}

function answeredLine(item: InboxItem): string {
  const setup = setupThreadCard(item.thread ?? []);

  if (setup?.reply === undefined || SETUP_BUTTON_WORDS[setup.ask.card] === undefined) {
    return ANSWERED_LINE;
  }

  return setupAskCard(setup.ask, setup.reply).title;
}

export function chatAskBlocks(chatAsk: ChatAsk, place: ChatAskPlace): readonly SlackBlock[] {
  const { item } = chatAsk;
  const { link, workspace } = place;
  const asked = askMessageOf(item);

  if (asked?.ask === undefined) return [];
  const { status } = asked.ask;
  const lines = askDetailLines(asked.ask);
  const details = lines.length === 0 ? [] : [slackMarkdownBlock(lines.join("\n"), DETAIL_CHARS)];

  if (status === INBOX_ASK_STATUS.ANSWERED) return contextBlock(answeredLine(item), link);

  if (status !== INBOX_ASK_STATUS.OPEN) {
    return [...details, ...contextBlock(settledLine(status), link)];
  }

  const controls = askControls(item, asked, workspace);

  const actions =
    controls.buttons.length === 0 ? [] : [{ type: "actions", elements: controls.buttons }];

  const drawsAsk = knownAsk(asked.ask)?.type === INBOX_ASK.DO || controls.blocks.length > 0;

  return [
    ...(drawsAsk ? [] : details),
    ...controls.blocks,
    ...actions,
    ...contextBlock(waitingLine(item), link),
  ];
}
