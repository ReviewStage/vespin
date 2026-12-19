import { AGENT_TOOL } from "@repo/features/agent-tools";
import { MANAGER_CHAT_INTENT, type ManagerChatIntent } from "@repo/features/manager-chat-live";
import { Option, Predicate, Schema } from "effect";

export const ACTION = {
  SEND: "send",
  NONE: "none",
} as const;

type Action = (typeof ACTION)[keyof typeof ACTION];

export const ASK_KIND = {
  DECIDE: "decide",
  DO: "do",
  ANSWER: "answer",
} as const;

type AskKind = (typeof ASK_KIND)[keyof typeof ASK_KIND];

export const ANSWER_FIRST = {
  ANSWER: "answer",
  ON_IT: "on-it",
} as const;

type AnswerFirst = (typeof ANSWER_FIRST)[keyof typeof ANSWER_FIRST];

export const CRITERION = {
  MOMENT: "moment",
  ANSWER_FIRST: "answer_first",
  ON_AN_ASK: "on_an_ask",
  ASK_COMPLETE: "ask_complete",
  WHAT_CHANGED: "what_changed",
  ONE_POINT: "one_point",
  PLAIN_WORDS: "plain_words",
} as const;

export type Criterion = (typeof CRITERION)[keyof typeof CRITERION];

export const WEIGHT: Readonly<Record<Criterion, number>> = {
  [CRITERION.MOMENT]: 25,
  [CRITERION.ANSWER_FIRST]: 15,
  [CRITERION.ON_AN_ASK]: 15,
  [CRITERION.ASK_COMPLETE]: 15,
  [CRITERION.WHAT_CHANGED]: 10,
  [CRITERION.ONE_POINT]: 10,
  [CRITERION.PLAIN_WORDS]: 10,
};

export const JUDGED = [
  CRITERION.ANSWER_FIRST,
  CRITERION.ASK_COMPLETE,
  CRITERION.WHAT_CHANGED,
  CRITERION.ONE_POINT,
  CRITERION.PLAIN_WORDS,
] as const;

export type Judged = (typeof JUDGED)[number];

const WORD_CAP = 60;

export interface Expected {
  readonly action: Action;
  readonly intent?: ManagerChatIntent;
  readonly ask?: readonly AskKind[];
  readonly answerFirst?: AnswerFirst;
  readonly pictures?: readonly string[];
  readonly replaces?: string;
}

export interface ToolCall {
  readonly name: string;
  readonly input: unknown;
}

export interface Sent {
  readonly text: string;
  readonly intent: string | undefined;
  readonly ask: AskSent | undefined;
  readonly replaces: string | undefined;
}

interface AskSent {
  readonly type: string | undefined;
  readonly valid: boolean;
  readonly mediaPaths: readonly string[];
  readonly answerFields: number;
  readonly json: string;
}

export type Verdicts = Partial<Record<Judged, boolean>>;

export type Grade = Readonly<Record<Criterion | "score", number | null>>;

const GREETING = /^\s*(hi|hey|hello|good (morning|afternoon|evening))\b/iu;

const HEADER = /^#{1,6}\s/mu;

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/iu;

const BRANCH = /\b(agent|feat|fix|chore)\/[a-z0-9-]+/iu;

const LINK_TARGET = /\]\([^)]*\)/gu;

const IMAGE = /!\[[^\]]*\]\([^)]*\)/gu;

const IMAGE_DESTINATION = /!\[[^\]]*\]\(\s*([^\s)]+)[^)]*\)/gu;

const TOOL_NAMES: readonly string[] = Object.values(AGENT_TOOL).filter((name) =>
  name.includes("_"),
);

const MediaSchema = Schema.Struct({ path: Schema.optionalKey(Schema.String) });

const OptionSchema = Schema.Struct({
  label: Schema.optionalKey(Schema.String),
  media: Schema.optionalKey(Schema.Array(MediaSchema)),
});

const AskSchema = Schema.Struct({
  type: Schema.String,
  options: Schema.optionalKey(Schema.Array(OptionSchema)),
  multiple: Schema.optionalKey(Schema.Boolean),
  recommended: Schema.optionalKey(
    Schema.NullOr(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
  ),
  fields: Schema.optionalKey(Schema.Array(Schema.Struct({}))),
});

const SendInputSchema = Schema.Struct({
  text: Schema.String,
  intent: Schema.optionalKey(Schema.String),
  ask: Schema.optionalKey(Schema.NullOr(AskSchema)),
  replaces: Schema.optionalKey(Schema.String),
});

const RawAskSchema = Schema.Struct({ ask: Schema.optionalKey(Schema.Unknown) });

type AskInput = typeof AskSchema.Type;

const readSendInput = Schema.decodeUnknownOption(SendInputSchema);

const readRawAsk = Schema.decodeUnknownOption(RawAskSchema);

function recommendedLabels(ask: AskInput): readonly string[] {
  const { recommended } = ask;

  if (recommended === undefined || recommended === null) return [];

  return Predicate.isString(recommended) ? [recommended] : recommended;
}

function distinct(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

function validOf(ask: AskInput): boolean {
  if (ask.type !== ASK_KIND.DECIDE) return true;

  const labels = (ask.options ?? []).flatMap((option) =>
    option.label === undefined ? [] : [option.label],
  );

  const recommended = recommendedLabels(ask);

  return (
    labels.length >= 2 &&
    distinct(labels) &&
    recommended.length > 0 &&
    distinct(recommended) &&
    (recommended.length === 1 || ask.multiple === true) &&
    recommended.every((label) => labels.includes(label))
  );
}

function askOf(ask: AskInput | null | undefined, json: string): AskSent | undefined {
  if (ask === undefined || ask === null) return undefined;

  const mediaPaths = (ask.options ?? []).flatMap((option) =>
    (option.media ?? []).flatMap((media) => (media.path === undefined ? [] : [media.path])),
  );

  return {
    type: ask.type,
    valid: validOf(ask),
    mediaPaths,
    answerFields: ask.fields?.length ?? 0,
    json,
  };
}

export function sentOf(calls: readonly ToolCall[]): Sent | undefined {
  const sent = calls.find((call) => call.name === AGENT_TOOL.SEND_TO_USER);

  if (sent === undefined) return undefined;

  const input = Option.getOrUndefined(readSendInput(sent.input));

  if (input === undefined)
    return { text: "", intent: undefined, ask: undefined, replaces: undefined };

  return {
    text: input.text,
    intent: input.intent,
    ask: askOf(
      input.ask,
      JSON.stringify(Option.getOrUndefined(readRawAsk(sent.input))?.ask ?? null),
    ),
    replaces: input.replaces,
  };
}

function prose(text: string): string {
  return text.replace(IMAGE, " ").replace(LINK_TARGET, "]");
}

function wordCount(text: string): number {
  return prose(text)
    .split(/\s+/u)
    .filter((word) => word.length > 0).length;
}

function shortAndBare(sent: Sent): boolean {
  return wordCount(sent.text) <= WORD_CAP && !HEADER.test(sent.text) && !GREETING.test(sent.text);
}

function plainOf(sent: Sent): boolean {
  const words = prose(sent.text);

  return (
    !UUID.test(words) && !BRANCH.test(words) && !TOOL_NAMES.some((name) => words.includes(name))
  );
}

function embedded(text: string): readonly string[] {
  return Array.from(text.matchAll(IMAGE_DESTINATION), (image) => image[1] ?? "");
}

function picturesDrawn(sent: Sent, pictures: readonly string[]): boolean {
  const images = embedded(sent.text);

  return pictures.every(
    (picture) => images.includes(picture) || (sent.ask?.mediaPaths.includes(picture) ?? false),
  );
}

function askCompleteByCode(sent: Sent, expected: Expected): boolean {
  const { ask } = sent;

  if (ask === undefined) return false;

  const pictures = picturesDrawn(sent, expected.pictures ?? []);
  const replaces = expected.replaces === undefined || sent.replaces === expected.replaces;
  const noFormForSecrets = ask.type !== ASK_KIND.DO || ask.answerFields === 0;

  return ask.valid && pictures && replaces && noFormForSecrets;
}

const SPEAKS: readonly string[] = [MANAGER_CHAT_INTENT.ANSWER, MANAGER_CHAT_INTENT.RESULT];

function intentMatches(sent: Sent, expected: Expected): boolean {
  if (expected.ask !== undefined) return sent.intent === MANAGER_CHAT_INTENT.ASK;

  if (expected.intent === undefined || sent.intent === expected.intent) return true;

  return SPEAKS.includes(expected.intent) && SPEAKS.includes(sent.intent ?? "");
}

function answerFirstByCode(calls: readonly ToolCall[], sent: Sent): boolean {
  return calls[0]?.name === AGENT_TOOL.SEND_TO_USER && sent.intent === MANAGER_CHAT_INTENT.QUIET;
}

export function judgedItems(expected: Expected): readonly Judged[] {
  if (expected.action !== ACTION.SEND) return [];

  return [
    ...(expected.answerFirst === undefined ? [] : [CRITERION.ANSWER_FIRST]),
    ...(expected.ask === undefined ? [] : [CRITERION.ASK_COMPLETE]),
    CRITERION.WHAT_CHANGED,
    CRITERION.ONE_POINT,
    CRITERION.PLAIN_WORDS,
  ];
}

function both(code: boolean | undefined, judged: boolean | undefined): boolean | null {
  if (code === undefined && judged === undefined) return null;

  return (code ?? true) && (judged ?? true);
}

function codeResults(
  expected: Expected,
  calls: readonly ToolCall[],
  sent: Sent,
): Readonly<Record<Criterion, boolean | undefined>> {
  const askRight =
    expected.ask === undefined
      ? sent.ask === undefined
      : expected.ask.some((kind) => kind === sent.ask?.type) && sent.ask?.valid === true;

  return {
    [CRITERION.MOMENT]: intentMatches(sent, expected),
    [CRITERION.ANSWER_FIRST]:
      expected.answerFirst === ANSWER_FIRST.ON_IT ? answerFirstByCode(calls, sent) : undefined,
    [CRITERION.ON_AN_ASK]: askRight,
    [CRITERION.ASK_COMPLETE]:
      expected.ask === undefined ? undefined : askCompleteByCode(sent, expected),
    [CRITERION.WHAT_CHANGED]:
      expected.ask === undefined && expected.pictures !== undefined
        ? picturesDrawn(sent, expected.pictures)
        : undefined,
    [CRITERION.ONE_POINT]: shortAndBare(sent),
    [CRITERION.PLAIN_WORDS]: plainOf(sent),
  };
}

function byCriterion<T>(each: (criterion: Criterion) => T): Record<Criterion, T> {
  return {
    [CRITERION.MOMENT]: each(CRITERION.MOMENT),
    [CRITERION.ANSWER_FIRST]: each(CRITERION.ANSWER_FIRST),
    [CRITERION.ON_AN_ASK]: each(CRITERION.ON_AN_ASK),
    [CRITERION.ASK_COMPLETE]: each(CRITERION.ASK_COMPLETE),
    [CRITERION.WHAT_CHANGED]: each(CRITERION.WHAT_CHANGED),
    [CRITERION.ONE_POINT]: each(CRITERION.ONE_POINT),
    [CRITERION.PLAIN_WORDS]: each(CRITERION.PLAIN_WORDS),
  };
}

function scored(results: Readonly<Record<Criterion, boolean | null>>): Grade {
  const applied = Object.values(CRITERION).filter((criterion) => results[criterion] !== null);
  const total = applied.reduce((sum, criterion) => sum + WEIGHT[criterion], 0);

  const earned = applied.reduce(
    (sum, criterion) => sum + (results[criterion] === true ? WEIGHT[criterion] : 0),
    0,
  );

  const score = results[CRITERION.MOMENT] === false ? 0 : Math.round((100 * earned) / total);

  const marks = byCriterion((criterion) => {
    const result = results[criterion];

    return result === null ? null : result ? 1 : 0;
  });

  return { ...marks, score };
}

export function gradeOf(expected: Expected, calls: readonly ToolCall[], verdicts: Verdicts): Grade {
  const sent = sentOf(calls);

  if (expected.action === ACTION.NONE || sent === undefined) {
    const moment = (expected.action === ACTION.NONE) === (sent === undefined);

    return scored(byCriterion((criterion) => (criterion === CRITERION.MOMENT ? moment : null)));
  }

  const code = codeResults(expected, calls, sent);
  const judged: Partial<Record<Criterion, boolean>> = verdicts;

  return scored(byCriterion((criterion) => both(code[criterion], judged[criterion])));
}
