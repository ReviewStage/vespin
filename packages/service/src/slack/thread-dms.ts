import { randomUUID } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { Database } from "@repo/database/core/query";
import { organization } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_REPLY,
  type InboxAskStatus,
  type InboxReadAsk,
  inboxReadAskSchema,
  knownAsk,
} from "@repo/features/inbox-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  type SlackBlock,
  SlackBot,
  type SlackMessage,
  type SlackMessageContent,
  type SlackWorkspaceBot,
} from "./slack-bot.js";
import { slackClipped, slackMarkdownBlock } from "./slack-markdown.js";

const SLACK_TEXT_BOUND = { HEADER: 150, BUTTON: 75, OPTION: 75 } as const;

const TITLE_PREFIX = "📥 ";

const OPEN_ASK_PREVIEW_CHARS = 500;

const RECOMMENDED_NOTE = " (Recommended)";

const SUBMIT_LABEL = "Submit";

export const SLACK_PICKS_ACTION = "picks";

const SLACK_DO_REPLIES = [INBOX_REPLY.DONE, INBOX_REPLY.NOT_DONE] as const;

export type SlackDoReply = (typeof SLACK_DO_REPLIES)[number];

const DO_BUTTON = {
  [INBOX_REPLY.DONE]: "Mark done",
  [INBOX_REPLY.NOT_DONE]: "Couldn't do it",
} as const satisfies Record<SlackDoReply, string>;

const DO_LINE = {
  [INBOX_REPLY.DONE]: "You marked it done",
  [INBOX_REPLY.NOT_DONE]: "You couldn't do it",
} as const satisfies Record<SlackDoReply, string>;

const STEP_INDENT = "   ";

const SETTLED_LINE = {
  [INBOX_ASK_STATUS.ANSWERED]: `Answered in ${PRODUCT_NAME}`,
  [INBOX_ASK_STATUS.WITHDRAWN]: "Withdrawn",
  [INBOX_ASK_STATUS.REPLACED]: "Replaced by a newer ask",
} as const;

export function chosenLine(labels: readonly string[]): string {
  return `You chose ${labels.join(", ")}`;
}

export function doneLine(reply: SlackDoReply): string {
  return DO_LINE[reply];
}

export const SlackChoiceSchema = Schema.fromJsonString(
  Schema.Struct({
    item: Schema.String,
    ask: Schema.String,
    choice: Schema.optionalKey(Schema.String),
    reply: Schema.optionalKey(Schema.Literals(SLACK_DO_REPLIES)),
  }),
);

export type SlackChoice = typeof SlackChoiceSchema.Type;

export interface AskControls {
  readonly blocks: readonly SlackBlock[];
  readonly buttons: readonly SlackBlock[];
}

const NO_CONTROLS: AskControls = { blocks: [], buttons: [] };

interface ThreadDmView {
  readonly title: string;
  readonly text: string;
  readonly link: string;
  readonly titled?: boolean;
}

function askSteps(ask: InboxReadAsk | undefined): readonly string[] {
  const known = ask === undefined ? undefined : knownAsk(ask);

  return known?.type === INBOX_ASK.DO ? known.steps : [];
}

function wordsWithSteps(text: string, steps: readonly string[]): string {
  if (steps.length === 0) return text;

  const list = steps.map(
    (step, at) => `${at + 1}. ${step.trim().replaceAll("\n", `\n${STEP_INDENT}`)}`,
  );

  return [text.trim(), ...list].filter((part) => part !== "").join("\n\n");
}

export function askControls(
  itemId: string,
  message: { readonly id: string; readonly ask?: InboxReadAsk | undefined },
  doReplies: readonly SlackDoReply[] = SLACK_DO_REPLIES,
): AskControls {
  if (message.ask === undefined || message.ask.status !== INBOX_ASK_STATUS.OPEN) {
    return NO_CONTROLS;
  }

  const ask = knownAsk(message.ask);

  if (ask?.type === INBOX_ASK.DO) {
    const buttons = doReplies.map((reply) => ({
      type: "button",
      text: { type: "plain_text", text: DO_BUTTON[reply] },
      action_id: randomUUID(),
      value: Schema.encodeSync(SlackChoiceSchema)({ item: itemId, ask: message.id, reply }),
      ...(reply === INBOX_REPLY.DONE ? { style: "primary" } : undefined),
    }));

    return { blocks: [], buttons };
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

  if (ask.multiple !== true) {
    const buttons = ask.options.map(({ label }) => ({
      type: "button",
      text: { type: "plain_text", text: slackClipped(label, SLACK_TEXT_BOUND.BUTTON) },
      action_id: randomUUID(),
      value: value(label),
      ...(recommended.has(label) ? { style: "primary" } : undefined),
    }));

    return { blocks: [], buttons };
  }

  const options = ask.options.map(({ label }, index) => {
    const note = recommended.has(label) ? RECOMMENDED_NOTE : "";
    const text = `${slackClipped(label, SLACK_TEXT_BOUND.OPTION - note.length)}${note}`;

    return { text: { type: "plain_text", text }, value: String(index) };
  });

  return {
    blocks: [
      {
        type: "actions",
        elements: [{ type: "checkboxes", action_id: SLACK_PICKS_ACTION, options }],
      },
    ],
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

function titleHeader(title: string): SlackBlock {
  const text = slackClipped(`${TITLE_PREFIX}${title}`, SLACK_TEXT_BOUND.HEADER);

  return { type: "header", text: { type: "plain_text", text } };
}

function openButton(link: string): SlackBlock {
  return {
    type: "button",
    text: { type: "plain_text", text: `Open in ${PRODUCT_NAME}` },
    url: link,
  };
}

function titleDmContent(
  title: string,
  link: string,
  openAsk = "",
  controls: AskControls = NO_CONTROLS,
): SlackMessageContent {
  const words = openAsk.trim();

  return {
    text: `${TITLE_PREFIX}${title}`,
    blocks: [
      titleHeader(title),
      ...(words === "" ? [] : [slackMarkdownBlock(words, OPEN_ASK_PREVIEW_CHARS)]),
      ...controls.blocks,
      { type: "actions", elements: [...controls.buttons, openButton(link)] },
    ],
  };
}

function threadDmContent(
  view: ThreadDmView,
  line?: string,
  controls: AskControls = NO_CONTROLS,
): SlackMessageContent {
  const words = view.text.trim();

  const blocks: SlackBlock[] = [
    ...(view.titled === true ? [titleHeader(view.title)] : []),
    ...(words === "" ? [] : [slackMarkdownBlock(words)]),
    ...(line === undefined
      ? []
      : [{ type: "context", elements: [{ type: "plain_text", text: line }] }]),
    ...controls.blocks,
    {
      type: "actions",
      elements: [...controls.buttons, openButton(view.link)],
    },
  ];

  return { text: line === undefined ? view.title : `${view.title} · ${line}`, blocks };
}

const findItemPlace = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({
    title: Schema.String,
    agentId: Schema.String,
    organizationId: Schema.String,
    step: Schema.String,
  }),
  execute: (itemId) =>
    Database.use((db) =>
      db
        .select({
          title: inboxItem.title,
          agentId: inboxItem.agentId,
          organizationId: inboxItem.organizationId,
          step: organization.slug,
        })
        .from(inboxItem)
        .innerJoin(organization, eq(organization.id, inboxItem.organizationId))
        .where(eq(inboxItem.id, itemId)),
    ),
});

const SlackDmSchema = Schema.Struct({
  channel: Schema.String,
  ts: Schema.String,
  to: Schema.optionalKey(Schema.String),
  thread: Schema.optionalKey(Schema.String),
  settled: Schema.optionalKey(Schema.Boolean),
});

const findMessageDm = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ dm: SlackDmSchema }),
  execute: (messageId) =>
    Database.use((db) =>
      db
        .select({ dm: inboxMessage.slackDm })
        .from(inboxMessage)
        .where(and(eq(inboxMessage.id, messageId), isNotNull(inboxMessage.slackDm))),
    ),
});

interface TitleDm {
  readonly channel: string;
  readonly ts: string;
}

const findOpenAskAt = SqlSchema.findOneOption({
  Request: Schema.Struct({ itemId: Schema.String, channel: Schema.String, ts: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, text: Schema.String, ask: inboxReadAskSchema }),
  execute: ({ itemId, channel, ts }) =>
    Database.use((db) =>
      db
        .select({
          id: inboxMessage.id,
          text: sql<string>`coalesce(${inboxMessage.itemText}, ${inboxMessage.text})`,
          ask: inboxMessage.ask,
        })
        .from(inboxMessage)
        .where(
          and(
            eq(inboxMessage.itemId, itemId),
            sql`${inboxMessage.slackDm} ->> 'channel' = ${channel}`,
            sql`${inboxMessage.slackDm} ->> 'thread' = ${ts}`,
            sql`${inboxMessage.ask} ->> 'status' = ${INBOX_ASK_STATUS.OPEN}`,
          ),
        )
        .orderBy(desc(inboxMessage.createdAt))
        .limit(1),
    ),
});

const findDmAt = SqlSchema.findOneOption({
  Request: Schema.Struct({ channel: Schema.String, ts: Schema.String }),
  Result: Schema.Struct({
    itemId: Schema.String,
    organizationId: Schema.String,
    dm: SlackDmSchema,
  }),
  execute: ({ channel, ts }) =>
    Database.use((db) =>
      db
        .select({
          itemId: inboxMessage.itemId,
          organizationId: inboxItem.organizationId,
          dm: inboxMessage.slackDm,
        })
        .from(inboxMessage)
        .innerJoin(inboxItem, eq(inboxItem.id, inboxMessage.itemId))
        .where(
          and(
            sql`${inboxMessage.slackDm} ->> 'channel' = ${channel}`,
            sql`coalesce(${inboxMessage.slackDm} ->> 'thread', ${inboxMessage.slackDm} ->> 'ts') = ${ts}`,
          ),
        )
        .orderBy(desc(inboxMessage.createdAt))
        .limit(1),
    ),
});

function redrawTitleDms(
  bot: SlackWorkspaceBot,
  itemId: string,
  thread: { readonly title: string; readonly link: string },
  titles: readonly TitleDm[],
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.forEach(
    titles,
    (at) =>
      Effect.flatMap(findOpenAskAt({ itemId, ...at }), (open) => {
        const content = Option.match(open, {
          onNone: () => titleDmContent(thread.title, thread.link),
          onSome: (message) =>
            titleDmContent(
              thread.title,
              thread.link,
              wordsWithSteps(message.text, askSteps(message.ask)),
              askControls(itemId, message),
            ),
        });

        return bot.update(at.channel, at.ts, content);
      }),
    { discard: true },
  );
}

function threadLink(itemId: string, place: { readonly step: string }) {
  return linkOf({ kind: LINK_DESTINATION.INBOX_ITEM, itemId }, place.step);
}

export function itemWorkspace(
  itemId: string,
): Effect.Effect<
  Option.Option<{ readonly organizationId: string; readonly agentId: string }>,
  StoreFailure,
  DatabaseServices
> {
  return Effect.map(
    findItemPlace(itemId),
    Option.map(({ organizationId, agentId }) => ({ organizationId, agentId })),
  );
}

export function threadDmAt(
  channel: string,
  threadTs: string,
): Effect.Effect<
  Option.Option<{
    readonly itemId: string;
    readonly organizationId: string;
    readonly to: string | undefined;
  }>,
  StoreFailure,
  DatabaseServices
> {
  return Effect.map(
    findDmAt({ channel, ts: threadTs }),
    Option.map(({ itemId, organizationId, dm }) => ({ itemId, organizationId, to: dm.to })),
  );
}

export function askDmIn(
  askId: string,
  at: { readonly channel: string; readonly threadTs: string },
): Effect.Effect<Option.Option<SlackMessage>, StoreFailure, DatabaseServices> {
  return Effect.map(
    findMessageDm(askId),
    Option.flatMap(({ dm }) =>
      dm.channel === at.channel && (dm.thread ?? dm.ts) === at.threadTs
        ? Option.some({ channel: dm.channel, ts: dm.ts })
        : Option.none(),
    ),
  );
}

export function rewriteThreadDm(
  dm: SlackMessage,
  itemId: string,
  message: {
    readonly id: string;
    readonly text: string;
    readonly ask?: InboxReadAsk | undefined;
  },
  line: string,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const slack = yield* Effect.serviceOption(SlackBot);

    if (Option.isNone(slack) || !slack.value.configured) return;
    const place = yield* findItemPlace(itemId);

    if (Option.isNone(place)) return;
    const bot = yield* slack.value.forWorkspace(place.value.organizationId);
    const kept = yield* findMessageDm(message.id);

    if (Option.isNone(kept)) return;
    const link = threadLink(itemId, place.value);

    if (kept.value.dm.thread === dm.ts) {
      yield* redrawTitleDms(bot, itemId, { title: place.value.title, link }, [dm]);

      return;
    }

    const view = {
      title: place.value.title,
      text: wordsWithSteps(message.text, askSteps(message.ask)),
      link,
      titled: kept.value.dm.thread === undefined,
    };

    yield* bot.update(dm.channel, dm.ts, threadDmContent(view, line));
  });
}

export function settledLine(status: InboxAskStatus | undefined): string {
  return status === undefined || status === INBOX_ASK_STATUS.OPEN
    ? `No longer open in ${PRODUCT_NAME}`
    : SETTLED_LINE[status];
}
