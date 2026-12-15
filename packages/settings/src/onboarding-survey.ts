import { PRODUCT_NAME } from "@repo/features/product-name";
import type { UnparsedWireValue } from "@repo/wire";
import { Option, Schema, SchemaTransformation } from "effect";

export const SURVEY_OTHER = "other";

const SURVEY_REFERRAL = {
  FRIEND_OR_COLLEAGUE: "friend_or_colleague",
  X: "x",
  LINKEDIN: "linkedin",
  HACKER_NEWS: "hacker_news",
  GITHUB: "github",
  SEARCH_ENGINE: "search_engine",
  OTHER: SURVEY_OTHER,
} as const;

export type SurveyReferral = (typeof SURVEY_REFERRAL)[keyof typeof SURVEY_REFERRAL];

const SURVEY_ROLE = {
  ENGINEER: "engineer",
  ENGINEERING_MANAGER: "engineering_manager",
  FOUNDER: "founder",
  PRODUCT_MANAGER: "product_manager",
  OTHER: SURVEY_OTHER,
} as const;

export type SurveyRole = (typeof SURVEY_ROLE)[keyof typeof SURVEY_ROLE];

const SURVEY_INTENT = {
  PARALLEL_AGENTS: "parallel_agents",
  AGENT_INBOX: "agent_inbox",
  CLOUD_AGENTS: "cloud_agents",
  TEAM_AGENTS: "team_agents",
  EXPLORING: "exploring",
  OTHER: SURVEY_OTHER,
} as const;

export type SurveyIntent = (typeof SURVEY_INTENT)[keyof typeof SURVEY_INTENT];

export const SURVEY_REFERRAL_LABEL = {
  [SURVEY_REFERRAL.FRIEND_OR_COLLEAGUE]: "Friend or colleague",
  [SURVEY_REFERRAL.X]: "X (Twitter)",
  [SURVEY_REFERRAL.LINKEDIN]: "LinkedIn",
  [SURVEY_REFERRAL.HACKER_NEWS]: "Hacker News",
  [SURVEY_REFERRAL.GITHUB]: "GitHub",
  [SURVEY_REFERRAL.SEARCH_ENGINE]: "Search engine",
  [SURVEY_REFERRAL.OTHER]: "Other",
} as const satisfies Record<SurveyReferral, string>;

export const SURVEY_ROLE_LABEL = {
  [SURVEY_ROLE.ENGINEER]: "Engineer",
  [SURVEY_ROLE.ENGINEERING_MANAGER]: "Engineering manager",
  [SURVEY_ROLE.FOUNDER]: "Founder",
  [SURVEY_ROLE.PRODUCT_MANAGER]: "Product manager",
  [SURVEY_ROLE.OTHER]: "Other",
} as const satisfies Record<SurveyRole, string>;

export const SURVEY_INTENT_LABEL = {
  [SURVEY_INTENT.PARALLEL_AGENTS]: "Automate coding work",
  [SURVEY_INTENT.AGENT_INBOX]: "Inbox for agents",
  [SURVEY_INTENT.CLOUD_AGENTS]: "Work from anywhere",
  [SURVEY_INTENT.TEAM_AGENTS]: "Collaborate with my team",
  [SURVEY_INTENT.EXPLORING]: "Just exploring",
  [SURVEY_INTENT.OTHER]: "Other",
} as const satisfies Record<SurveyIntent, string>;

export const SURVEY_QUESTION = {
  REFERRAL: `How did you hear about ${PRODUCT_NAME}?`,
  ROLE: "What's your role?",
  INTENT: `What do you hope ${PRODUCT_NAME} helps with?`,
} as const;

export const SURVEY_OTHER_MAX_CHARS = 100;

const otherWords = Schema.String.check(
  Schema.isMaxLength(SURVEY_OTHER_MAX_CHARS),
  Schema.makeFilter((words) => words.trim() !== ""),
);

function wordsBesideOther(
  answers: readonly string[] | undefined,
  words: string | undefined,
): boolean {
  return words === undefined || answers?.includes(SURVEY_OTHER) === true;
}

function answersOf<Value extends string>(values: readonly Value[]) {
  const answer = Schema.Literals(values);
  const answers = Schema.NonEmptyArray(answer).check(Schema.isUnique());

  const lone = answer.pipe(
    Schema.decodeTo(
      answers,
      SchemaTransformation.transform({
        decode: (one): typeof answers.Type => [one],
        encode: (all) => all[0],
      }),
    ),
  );

  return Schema.Union([answers, lone]);
}

const onboardingSurveySchema = Schema.Struct({
  referral: Schema.optionalKey(answersOf(Object.values(SURVEY_REFERRAL))),
  referralOther: Schema.optionalKey(otherWords),
  role: Schema.optionalKey(answersOf(Object.values(SURVEY_ROLE))),
  roleOther: Schema.optionalKey(otherWords),
  intent: Schema.optionalKey(answersOf(Object.values(SURVEY_INTENT))),
  intentOther: Schema.optionalKey(otherWords),
}).check(
  Schema.makeFilter(
    (survey) =>
      wordsBesideOther(survey.referral, survey.referralOther) &&
      wordsBesideOther(survey.role, survey.roleOther) &&
      wordsBesideOther(survey.intent, survey.intentOther),
  ),
);

export type OnboardingSurvey = typeof onboardingSurveySchema.Type;

const onboardingSurveyJson = Schema.fromJsonString(onboardingSurveySchema);

const decodeSurvey = Schema.decodeUnknownOption(onboardingSurveyJson);

const encodeSurvey = Schema.encodeSync(onboardingSurveyJson);

export function onboardingSurveyFrom(value: UnparsedWireValue): OnboardingSurvey | undefined {
  return Option.getOrUndefined(decodeSurvey(value));
}

export function isOnboardingSurveyJson(value: UnparsedWireValue): value is string {
  return onboardingSurveyFrom(value) !== undefined;
}

export function onboardingSurveyHasAnswer(survey: OnboardingSurvey): boolean {
  return survey.referral !== undefined || survey.role !== undefined || survey.intent !== undefined;
}

export function onboardingSurveyStored(survey: OnboardingSurvey): string {
  return encodeSurvey(survey);
}

export interface SurveyOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
}

function optionsOf<Value extends string>(
  labels: Readonly<Record<Value, string>>,
  offered: readonly Value[],
): readonly SurveyOption<Value>[] {
  return offered.map((value) => ({ value, label: labels[value] }));
}

export const SURVEY_OPTIONS = {
  REFERRAL: optionsOf<SurveyReferral>(SURVEY_REFERRAL_LABEL, [
    SURVEY_REFERRAL.FRIEND_OR_COLLEAGUE,
    SURVEY_REFERRAL.X,
    SURVEY_REFERRAL.HACKER_NEWS,
    SURVEY_REFERRAL.GITHUB,
    SURVEY_REFERRAL.SEARCH_ENGINE,
    SURVEY_REFERRAL.OTHER,
  ]),
  ROLE: optionsOf<SurveyRole>(SURVEY_ROLE_LABEL, [
    SURVEY_ROLE.ENGINEER,
    SURVEY_ROLE.ENGINEERING_MANAGER,
    SURVEY_ROLE.FOUNDER,
    SURVEY_ROLE.OTHER,
  ]),
  INTENT: optionsOf<SurveyIntent>(SURVEY_INTENT_LABEL, [
    SURVEY_INTENT.PARALLEL_AGENTS,
    SURVEY_INTENT.CLOUD_AGENTS,
    SURVEY_INTENT.TEAM_AGENTS,
    SURVEY_INTENT.EXPLORING,
    SURVEY_INTENT.OTHER,
  ]),
} as const;

export type SurveyDraft = {
  readonly [Key in keyof OnboardingSurvey]?: OnboardingSurvey[Key] | undefined;
};

export function surveyInOfferedOrder<Value extends string>(
  options: readonly SurveyOption<Value>[],
  picked: readonly Value[],
): readonly [Value, ...Value[]] | undefined {
  const offered = options.map((option) => option.value);

  const [first, ...rest] = [
    ...offered.filter((value) => picked.includes(value)),
    ...picked.filter((value) => !offered.includes(value)),
  ];

  return first === undefined ? undefined : [first, ...rest];
}

export function surveyDraftAnswered(answers: SurveyDraft): boolean {
  return (
    answers.referral !== undefined || answers.role !== undefined || answers.intent !== undefined
  );
}

export function surveyKept(answers: SurveyDraft): OnboardingSurvey {
  const words = (picked: readonly string[] | undefined, other: string | undefined) => {
    const trimmed = other?.trim();

    return picked?.includes(SURVEY_OTHER) === true && trimmed ? trimmed : undefined;
  };

  const referralOther = words(answers.referral, answers.referralOther);
  const roleOther = words(answers.role, answers.roleOther);
  const intentOther = words(answers.intent, answers.intentOther);

  return {
    ...(answers.referral === undefined ? undefined : { referral: answers.referral }),
    ...(referralOther === undefined ? undefined : { referralOther }),
    ...(answers.role === undefined ? undefined : { role: answers.role }),
    ...(roleOther === undefined ? undefined : { roleOther }),
    ...(answers.intent === undefined ? undefined : { intent: answers.intent }),
    ...(intentOther === undefined ? undefined : { intentOther }),
  };
}

export function sameSurveyAnswers(
  one: OnboardingSurvey | undefined,
  other: OnboardingSurvey,
): boolean {
  return one !== undefined && onboardingSurveyStored(one) === onboardingSurveyStored(other);
}
