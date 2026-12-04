import { isUuid } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { agentStartRequestFields, hasWordsOrFiles } from "./agent-wire.js";
import { decodedStep, encodedStep } from "./link-grammar.js";
import { isLinkHome, LINK_ORIGIN } from "./link-home.js";
import { parsedUrl } from "./parsed-url.js";

export const REPLY_BUTTON_ACTION = {
  START: "start",
  SEND: "send",
} as const;

export type ReplyButtonActionKind = (typeof REPLY_BUTTON_ACTION)[keyof typeof REPLY_BUTTON_ACTION];

export const REPLY_BUTTON_BOUNDS = {
  MAX_LABEL_CHARS: 60,
} as const;

const startActionSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(REPLY_BUTTON_ACTION.START),
  prompt: EffectSchema.String,
  title: EffectSchema.optionalKey(EffectSchema.String),
  branch: EffectSchema.optionalKey(EffectSchema.String),
  model: EffectSchema.optionalKey(EffectSchema.String),
  effort: EffectSchema.optionalKey(EffectSchema.String),
});

const sendActionSchema = EffectSchema.Struct({
  kind: EffectSchema.Literal(REPLY_BUTTON_ACTION.SEND),
  agentId: EffectSchema.String,
  text: EffectSchema.String,
});

export const replyButtonActionSchema = EffectSchema.Union([startActionSchema, sendActionSchema]);

export type ReplyButtonAction = typeof replyButtonActionSchema.Type;

const BUTTON_STEP = { AGENT: "agent", BUTTON: "button" } as const;

export interface ReplyButtonLink {
  readonly workspace: string;
  readonly agentId: string;
  readonly buttonId: string;
}

export function replyButtonLinkOf(link: ReplyButtonLink): string {
  const steps = [
    link.workspace,
    BUTTON_STEP.AGENT,
    link.agentId,
    BUTTON_STEP.BUTTON,
    link.buttonId,
  ];

  return [LINK_ORIGIN, ...steps.map(encodedStep)].join("/");
}

export function readReplyButtonLink(target: string): ReplyButtonLink | undefined {
  const url = parsedUrl(target);

  if (url === undefined || !isLinkHome(url)) return undefined;
  const steps = url.pathname.replace(/\/$/u, "").split("/").slice(1).map(decodedStep);
  const [workspace, agentStep, agentId, buttonStep, buttonId, ...rest] = steps;

  if (workspace === undefined || workspace === "" || rest.length > 0) return undefined;

  if (agentStep !== BUTTON_STEP.AGENT || buttonStep !== BUTTON_STEP.BUTTON) return undefined;

  if (agentId === undefined || !isUuid(agentId)) return undefined;

  if (buttonId === undefined || !isUuid(buttonId)) return undefined;

  return { workspace, agentId, buttonId };
}

export const replyButtonSentSchema = EffectSchema.Struct({
  words: agentStartRequestFields.note.schema,
  attachments: agentStartRequestFields.attachments,
  title: agentStartRequestFields.title,
  branch: agentStartRequestFields.branch,
  model: agentStartRequestFields.model,
  effort: agentStartRequestFields.effort,
  disabledServers: agentStartRequestFields.disabledServers,
  runsOn: agentStartRequestFields.runsOn,
  permissionMode: agentStartRequestFields.permissionMode,
}).check(EffectSchema.makeFilter(({ words, attachments }) => hasWordsOrFiles(words, attachments)));

export type ReplyButtonSent = typeof replyButtonSentSchema.Type;

export const SUGGESTION_LEAD = "Suggested by";

const LEAD_END = ":\n\n";

export function suggestionLine(mention: string, words: string): string {
  return `${SUGGESTION_LEAD} ${mention}${LEAD_END}${words}`;
}

export function suggestionWords(text: string): string {
  const end = text.indexOf(LEAD_END);

  return text.startsWith(`${SUGGESTION_LEAD} `) && end >= 0
    ? text.slice(end + LEAD_END.length)
    : text;
}

const namedAgentSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  taskId: EffectSchema.NullOr(EffectSchema.String),
  title: EffectSchema.String,
});

const replyButtonPressSchema = EffectSchema.Struct({
  at: EffectSchema.Number,
  by: EffectSchema.NullOr(EffectSchema.String),
  byReader: EffectSchema.Boolean,
  agent: EffectSchema.NullOr(namedAgentSchema),
});

export const replyButtonViewSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  agentId: EffectSchema.String,
  label: EffectSchema.String,
  action: replyButtonActionSchema,
  repository: EffectSchema.NullOr(EffectSchema.String),
  sendTo: EffectSchema.NullOr(namedAgentSchema),
  pressed: EffectSchema.NullOr(replyButtonPressSchema),
});

export type ReplyButtonView = typeof replyButtonViewSchema.Type;
