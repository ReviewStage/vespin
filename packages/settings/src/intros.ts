import type { UnparsedWireValue } from "@repo/wire";
import { Option, Schema } from "effect";

export const INTRO = {
  AUTOMATIONS: "automations",
  INBOX: "inbox",
  TASK_OVERVIEW: "task_overview",
  BROWSER: "browser",
} as const;

export type Intro = (typeof INTRO)[keyof typeof INTRO];

const INTRO_LIST: readonly Intro[] = Object.values(INTRO);

const LAUNCH_INTROS: readonly Intro[] = [
  INTRO.AUTOMATIONS,
  INTRO.INBOX,
  INTRO.TASK_OVERVIEW,
  INTRO.BROWSER,
];

export const INTROS_SHIPPED_AT = new Date("2026-11-13T05:00:00Z");

const INTROS_SEEN_MAX = 64;

const INTRO_ID_MAX_CHARS = 64;

const introsSeenJson = Schema.fromJsonString(
  Schema.Array(Schema.String.check(Schema.isMaxLength(INTRO_ID_MAX_CHARS))).check(
    Schema.isMaxLength(INTROS_SEEN_MAX),
  ),
);

const decodeIntros = Schema.decodeUnknownOption(introsSeenJson);

const encodeIntros = Schema.encodeSync(introsSeenJson);

function storedIds(value: UnparsedWireValue): readonly string[] {
  return Option.getOrElse(decodeIntros(value), () => []);
}

function idsUnion(one: UnparsedWireValue, other: UnparsedWireValue): readonly string[] {
  return [...new Set([...storedIds(one), ...storedIds(other)])].sort().slice(0, INTROS_SEEN_MAX);
}

function isIntro(id: string): id is Intro {
  return INTRO_LIST.some((intro) => intro === id);
}

export function isIntrosSeenJson(value: UnparsedWireValue): value is string {
  return Option.isSome(decodeIntros(value));
}

export function introsSeenFrom(value: UnparsedWireValue): readonly Intro[] {
  return [...new Set(storedIds(value).filter(isIntro))];
}

export function introsSeenUnion(
  one: UnparsedWireValue,
  other: UnparsedWireValue,
): string | undefined {
  const ids = idsUnion(one, other);

  return ids.length === 0 ? undefined : encodeIntros(ids);
}

export function introsSeenWith(stored: UnparsedWireValue, intro: Intro): string {
  return encodeIntros(idsUnion(stored, encodeIntros([intro])));
}

export function introsSeenAnswered(
  stored: UnparsedWireValue,
  accountCreatedAt: Date | undefined,
): string | undefined {
  const launched = accountCreatedAt !== undefined && accountCreatedAt < INTROS_SHIPPED_AT;

  return introsSeenUnion(stored, launched ? encodeIntros(LAUNCH_INTROS) : undefined);
}
