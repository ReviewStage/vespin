import { randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { Database } from "@repo/database/core/query";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { slackChatMessage } from "@repo/database/schemas/slack-installation";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  answerWords,
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
  type InboxAnswers,
  type InboxAskStatus,
  type InboxField,
  type InboxItem,
  type InboxMessage,
  type InboxReadAsk,
  inboxWaitsOn,
  knownAsk,
  threadAnswered,
} from "@repo/features/inbox-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import type { HeardFrom } from "../inbox/inbox-procedures.js";
import {
  agentInboxItemOfKey,
  inboxItemWaitsOn,
  inboxItemWaitsOnOf,
  readInboxItem,
} from "../inbox/inbox-store.js";
import type { SlackBlock, SlackTeammate } from "./slack-bot.js";
import { slackClipped, slackMarkdownBlock } from "./slack-markdown.js";

const DETAIL_CHARS = 2_000;

const UNNAMED_ANSWERER = "a former member";

const PICKED_MARK = "✓";

const OPTION_GAP = "\u2003";

const SLACK_TEXT_BOUND = { BUTTON: 75, OPTION: 75 } as const;

const SLACK_CHECKBOXES_PER_GROUP = 10;

const MARKDOWN_SYNTAX = /[*_`~[\]<>]|https?:\/\//;

const MRKDWN_MARKUP = /[*_`~]/g;

const ZERO_WIDTH = "\u200B";

const UNPICKED_PAD = "\u2002\u2002";

const STEP_TICK_LABEL = "Done";

const STEP_SECTIONS_MAX = 40;

type TickOption = {
  readonly text: { readonly type: "plain_text"; readonly text: string };
  readonly value: string;
  readonly description?: { readonly type: "plain_text"; readonly text: string };
};

const RECOMMENDED_NOTE = " · Recommended";

const SUBMIT_LABEL = "Submit";

const CHOOSE_LABEL = "Choose";

export const SLACK_PICKS_ACTION = "picks";

const SLACK_DO_REPLIES = [INBOX_REPLY.DONE, INBOX_REPLY.NOT_DONE, INBOX_REPLY.ANSWERED] as const;

type SlackDoReply = (typeof SLACK_DO_REPLIES)[number];

const DO_BUTTON = { SEND: "Send", NOT_DONE: "Couldn't do it" } as const;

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
  readonly answeredAs: string | undefined;
}

interface AskControls {
  readonly blocks: readonly SlackBlock[];
  readonly buttons: readonly SlackBlock[];
}

const NO_CONTROLS: AskControls = { blocks: [], buttons: [] };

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

function stepTick(step: string, at: number): TickOption {
  return { text: { type: "plain_text", text: step }, value: String(at) };
}

function stepSection(step: string, at: number): SlackBlock {
  return {
    type: "section",
    text: { type: "mrkdwn", text: slackClipped(slackMrkdwnLiteral(step), DETAIL_CHARS) },
    accessory: {
      type: "checkboxes",
      action_id: SLACK_PICKS_ACTION,
      options: [stepTick(STEP_TICK_LABEL, at)],
    },
  };
}

function stepBlocks(steps: readonly string[]): readonly SlackBlock[] {
  if (steps.every(fitsATick)) return tickBlocks(steps.map(stepTick));

  if (steps.length <= STEP_SECTIONS_MAX) return steps.map(stepSection);

  return tickBlocks(steps.map((_, at) => stepTick(`Step ${at + 1}`, at)));
}

function doControls(itemId: string, askId: string, steps: readonly string[]): AskControls {
  const button = (reply: SlackDoReply, text: string, primary: boolean) => ({
    type: "button",
    text: { type: "plain_text", text },
    action_id: randomUUID(),
    value: Schema.encodeSync(SlackChoiceSchema)({ item: itemId, ask: askId, reply }),
    ...(primary ? { style: "primary" } : undefined),
  });

  return {
    blocks: stepBlocks(steps),
    buttons: [
      button(INBOX_REPLY.ANSWERED, DO_BUTTON.SEND, true),
      button(INBOX_REPLY.NOT_DONE, DO_BUTTON.NOT_DONE, false),
    ],
  };
}

function askControls(
  itemId: string,
  message: { readonly id: string; readonly ask?: InboxReadAsk | undefined },
): AskControls {
  if (message.ask === undefined || message.ask.status !== INBOX_ASK_STATUS.OPEN) {
    return NO_CONTROLS;
  }

  const ask = knownAsk(message.ask);

  if (ask?.type === INBOX_ASK.DO) return doControls(itemId, message.id, ask.steps);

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

const findAnswerAuthor = SqlSchema.findOneOption({
  Request: Schema.Struct({ itemId: Schema.String, askId: Schema.String }),
  Result: Schema.Struct({ name: Schema.String }),
  execute: ({ itemId, askId }) =>
    Database.use((db) =>
      db
        .select({ name: sql<string>`${inboxMessage.authorName}` })
        .from(inboxMessage)
        .where(
          and(
            eq(inboxMessage.itemId, itemId),
            isNotNull(inboxMessage.chatId),
            sql`${inboxMessage.answers}->>'ask' = ${askId}`,
          ),
        )
        .orderBy(desc(inboxMessage.createdAt))
        .limit(1),
    ),
});

function settledLine(status: InboxAskStatus | undefined): string {
  return status === undefined || status === INBOX_ASK_STATUS.OPEN
    ? `No longer open in ${PRODUCT_NAME}`
    : SETTLED_LINE[status];
}

function teammateHeard(teammate: NonNullable<SlackPresser["teammate"]>): HeardFrom {
  const { name } = teammate.card;

  return {
    sender: { kind: MESSAGE_SENDER.SLACK, name },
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

function fitsATick(step: string): boolean {
  return step.length <= SLACK_TEXT_BOUND.OPTION && !MARKDOWN_SYNTAX.test(step);
}

function waitingLine(item: InboxItem): string | undefined {
  const name = inboxWaitsOn(item)?.name;

  return name === undefined ? undefined : `Waiting on ${name}`;
}

function fieldLine(field: InboxField): string {
  const options = field.options ?? [];

  return options.length === 0 ? `• ${field.label}` : `• ${field.label}: ${options.join(" / ")}`;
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

function answerOf(item: InboxItem, asked: InboxMessage): InboxAnswers | undefined {
  return (item.thread ?? []).findLast((message) => message.answers?.ask === asked.id)?.answers;
}

function answeredLine(
  { item, answeredAs }: ChatAsk,
  answers: InboxAnswers | undefined,
  drawn: boolean,
): string {
  const by = `Answered by ${answeredAs ?? item.answeredBy?.name ?? UNNAMED_ANSWERER}`;

  if (answers === undefined) return by;

  return drawn && answers.reply !== INBOX_REPLY.NOT_DONE
    ? by
    : `${by}: ${answerWords(threadAnswered(item.thread ?? [], answers))}`;
}

function pickedBlocks(
  ask: InboxReadAsk,
  answers: InboxAnswers | undefined,
): readonly SlackBlock[] | undefined {
  const known = knownAsk(ask);

  if (answers === undefined) return undefined;

  if (known?.type === INBOX_ASK.DECIDE && answers.reply === INBOX_REPLY.CHOSE) {
    const chosen = new Set(answers.choices ?? []);

    if (chosen.size === 0) return undefined;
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

  if (known?.type !== INBOX_ASK.DO || known.steps.length === 0) return undefined;

  if (answers.reply === INBOX_REPLY.ANSWERED && (answers.steps ?? []).length === 0)
    return undefined;
  const ticked = new Set(answers.steps ?? []);

  return boundedSections(known.steps.map((step, at) => markedHead(step, ticked.has(at))));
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
    const stored = yield* readInboxItem(waitsOn.value, itemId);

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

    if (asked.ask?.status !== INBOX_ASK_STATUS.ANSWERED) {
      return Option.some({ item: found.value, answeredAs: undefined });
    }

    const author = yield* findAnswerAuthor({ itemId: found.value.id, askId: asked.id });

    return Option.some({
      item: found.value,
      answeredAs: Option.getOrUndefined(Option.map(author, ({ name }) => name)),
    });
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

export function answeredAhead(
  askId: string,
  answers: InboxAnswers,
  answeredAs: string | undefined,
): (chatAsk: ChatAsk) => ChatAsk {
  return (chatAsk) => {
    const { item } = chatAsk;
    const answerer = inboxWaitsOn(item);
    const thread = item.thread ?? [];
    const asked = thread.find((message) => message.id === askId);

    if (asked?.ask?.status !== INBOX_ASK_STATUS.OPEN || answerer === undefined) return chatAsk;
    const settled = { ...asked, ask: { ...asked.ask, status: INBOX_ASK_STATUS.ANSWERED } };

    const answer: InboxMessage = {
      id: randomUUID(),
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      member: answerer,
      text: "",
      answers,
      createdAt: asked.createdAt,
    };

    return {
      answeredAs,
      item: {
        ...item,
        answeredBy: answerer,
        thread: [...thread.map((message) => (message.id === askId ? settled : message)), answer],
      },
    };
  };
}

export function chatAskBlocks(chatAsk: ChatAsk, link: string | undefined): readonly SlackBlock[] {
  const { item } = chatAsk;
  const asked = askMessageOf(item);

  if (asked?.ask === undefined) return [];
  const { status } = asked.ask;
  const lines = askDetailLines(asked.ask);
  const details = lines.length === 0 ? [] : [slackMarkdownBlock(lines.join("\n"), DETAIL_CHARS)];

  if (status === INBOX_ASK_STATUS.ANSWERED) {
    const answers = answerOf(item, asked);
    const picked = pickedBlocks(asked.ask, answers);

    return [
      ...(picked ?? details),
      ...contextBlock(answeredLine(chatAsk, answers, picked !== undefined), link),
    ];
  }

  if (status !== INBOX_ASK_STATUS.OPEN) {
    return [...details, ...contextBlock(settledLine(status), link)];
  }

  const controls = askControls(item.id, asked);

  const actions =
    controls.buttons.length === 0 ? [] : [{ type: "actions", elements: controls.buttons }];

  const known = knownAsk(asked.ask);

  const drawsSteps =
    known?.type === INBOX_ASK.DO &&
    (known.steps.every(fitsATick) || known.steps.length <= STEP_SECTIONS_MAX);

  return [
    ...(drawsSteps ? [] : details),
    ...controls.blocks,
    ...actions,
    ...contextBlock(waitingLine(item), link),
  ];
}
