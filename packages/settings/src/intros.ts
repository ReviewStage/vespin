import type { UnparsedWireValue } from "@repo/wire";
import {
  encodeSeenIds,
  isSeenIdsJson,
  seenIdsFrom,
  seenIdsUnion,
  seenIdsWith,
} from "./seen-ids.js";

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

const INTROS_SHIPPED_AT = new Date("2026-11-13T05:00:00Z");

function isIntro(id: string): id is Intro {
  return INTRO_LIST.some((intro) => intro === id);
}

export function isIntrosSeenJson(value: UnparsedWireValue): value is string {
  return isSeenIdsJson(value);
}

export function introsSeenFrom(value: UnparsedWireValue): readonly Intro[] {
  return [...new Set(seenIdsFrom(value).filter(isIntro))];
}

export function introsSeenUnion(
  one: UnparsedWireValue,
  other: UnparsedWireValue,
): string | undefined {
  return seenIdsUnion(one, other);
}

export function introsSeenWith(stored: UnparsedWireValue, intro: Intro): string {
  return seenIdsWith(stored, intro);
}

export function introsSeenAnswered(
  stored: UnparsedWireValue,
  accountCreatedAt: Date | undefined,
): string | undefined {
  const launched = accountCreatedAt !== undefined && accountCreatedAt < INTROS_SHIPPED_AT;

  return seenIdsUnion(stored, launched ? encodeSeenIds(LAUNCH_INTROS) : undefined);
}
