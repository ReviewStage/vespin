import {
  USAGE_LIMIT_AGENT,
  type UsageLimitAgent,
  type UsageLimitNotice,
} from "@repo/wire/ui-messages";
import type { UsageHold } from "./agent-status.js";
import {
  API_KEY_NAME,
  PROVIDER_KEY_KIND,
  type SubscriptionKeySummary,
} from "./provider-key-wire.js";
import { dateOfText, dueText } from "./time-format.js";

const LIMITED_NAME = {
  [USAGE_LIMIT_AGENT.CLAUDE]: "Claude",
  [USAGE_LIMIT_AGENT.CODEX]: "Codex",
  [USAGE_LIMIT_AGENT.CURSOR]: "Grok Build",
  [USAGE_LIMIT_AGENT.GEMINI]: "Gemini",
} as const satisfies Record<UsageLimitAgent, string>;

export const RESET_CREDIT_WORDS = {
  VERB: "Use reset",
  RUNNING: "Using reset",
  NOT_SPENT: "Couldn't use a reset. Try again.",
  NO_CREDIT: "That reset is no longer available.",
  NO_EXPIRY: "Doesn't expire",
} as const;

export const PLAN_CAPS_WORDS = {
  REACHED: "Your plans are at the usage caps you set",
  RESUMES_AT: "Resumes at",
} as const;

export const USAGE_HOLD_WORDS = {
  SWITCH_MODEL: "Switch model",
  ADJUST_CAP: "Adjust cap",
} as const;

export function usageHoldWords(
  agent: UsageLimitAgent | undefined,
  hold: UsageHold,
  now: number,
  capPercent?: number,
): string {
  const cap = capPercent === undefined ? "usage cap" : `${capPercent}% cap`;
  const at = hold.onCap ? cap : "usage limit";
  const held = agent === undefined ? `At ${at}` : `${LIMITED_NAME[agent]} at ${at}`;

  return `${held}. Resets ${dueText(hold.resetsAt, now)}`;
}

export function usageLimitTitle(notice: UsageLimitNotice): string {
  const on = notice.moved === undefined ? "" : ` on ${notice.moved.from}`;

  return `${LIMITED_NAME[notice.agent]} usage limit reached${on}`;
}

const EMAIL_IN_BRACKETS = /\s*\([^()\s]+@[^()\s]+\)$/u;

const EMAIL = /^\S+@\S+$/u;

function payerShortName(name: string, unnamed: string): string {
  if (name.startsWith(`${API_KEY_NAME} · `)) return API_KEY_NAME;
  const short = name.replace(EMAIL_IN_BRACKETS, "");

  return short === "" || EMAIL.test(short) ? unnamed : short;
}

export interface UsageLimitLine {
  readonly said: string;
  readonly next: string;
  readonly names: string | undefined;
}

export function usageLimitLine(notice: UsageLimitNotice, now: number): UsageLimitLine {
  const plan = `${LIMITED_NAME[notice.agent]} plan`;

  if (notice.moved === undefined) {
    return {
      said: `${plan} hit its limit.`,
      next:
        notice.resetsAt === null
          ? "Send a message to continue."
          : `Back at ${dueText(notice.resetsAt, now)}.`,
      names: undefined,
    };
  }

  const { from, to } = notice.moved;
  const left = payerShortName(from, plan);
  const taken = payerShortName(to, "another plan");

  return {
    said: `${left} hit its limit.`,
    next: `Continued on ${taken}.`,
    names: left === from && taken === to ? undefined : `${from} to ${to}`,
  };
}

export function usageLimitPauseStanding(notice: UsageLimitNotice, now: number): boolean {
  return (
    notice.agent === USAGE_LIMIT_AGENT.CODEX && notice.resetsAt !== null && notice.resetsAt > now
  );
}

export function offersResetCredit(
  plan: SubscriptionKeySummary | undefined,
): plan is SubscriptionKeySummary {
  return (
    plan !== undefined &&
    plan.kind === PROVIDER_KEY_KIND.CHATGPT_OAUTH &&
    (plan.resetCredits ?? 0) > 0
  );
}

export function resetCreditPressWords(credits: number): string {
  return credits === 1 ? RESET_CREDIT_WORDS.VERB : `Use 1 of ${credits} resets`;
}

export function resetCreditExpiryWords(expiresAt: number | null, now: number): string {
  return expiresAt === null
    ? RESET_CREDIT_WORDS.NO_EXPIRY
    : `Expires ${dateOfText(expiresAt, now)}`;
}

export function resetCreditQuestionBody(plan: SubscriptionKeySummary): string {
  return `Resets the 5-hour and weekly limits on ${plan.label ?? plan.email ?? "this plan"}.`;
}
