import {
  USAGE_LIMIT_AGENT,
  type UsageLimitAgent,
  type UsageLimitNotice,
} from "@repo/wire/ui-messages";
import type { UsageHold } from "./agent-status.js";
import { PROVIDER_KEY_KIND, type SubscriptionKeySummary } from "./provider-key-wire.js";
import { distanceText, dueText } from "./time-format.js";

export const RESET_CREDIT_WORDS = {
  VERB: "Use reset",
  RUNNING: "Using reset",
  NOT_SPENT: "Couldn't use a reset. Try again.",
  NO_CREDIT: "That reset is no longer available.",
} as const;

export const PLAN_CAPS_WORDS = {
  REACHED: "Your plans are at the usage caps you set",
  RESUMES_AT: "Resumes at",
} as const;

export const USAGE_HOLD_WORDS = {
  SWITCH_MODEL: "Switch model",
  ADJUST_CAP: "Adjust usage cap",
} as const;

export function usageHoldTitle(
  agent: UsageLimitAgent | undefined,
  hold: UsageHold,
  own: boolean,
): string {
  if (!hold.onCap) {
    return agent === undefined ? "Usage limit reached" : `${agent} usage limit reached`;
  }

  const cap = own ? "at the usage cap you set" : "at its usage cap";

  return agent === undefined ? `This agent is ${cap}` : `${agent} is ${cap}`;
}

export function usageHoldResets(resetsAt: number, now: number): string {
  return `Resets ${dueText(resetsAt, now)}`;
}

export function usageHoldNext(resetsAt: number, now: number): string {
  const resets = usageHoldResets(resetsAt, now);

  return resetsAt > now ? `${resets}, ${distanceText(resetsAt - now)}` : resets;
}

export function usageLimitTitle(notice: UsageLimitNotice): string {
  const on = notice.moved === undefined ? "" : ` on ${notice.moved.from}`;

  return `${notice.agent} usage limit reached${on}`;
}

export function usageLimitNext(notice: UsageLimitNotice, now: number = Date.now()): string {
  if (notice.moved !== undefined) return `Continuing on ${notice.moved.to}`;

  if (notice.resetsAt === null) return "Send a message to continue";

  return `Resumes at ${dueText(notice.resetsAt, now)}`;
}

export function usageLimitPauseStanding(
  notice: UsageLimitNotice,
  now: number = Date.now(),
): boolean {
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

export function resetCreditQuestionBody(plan: SubscriptionKeySummary): string {
  return `Resets the 5-hour and weekly limits on ${plan.label ?? plan.email ?? "this plan"}.`;
}
