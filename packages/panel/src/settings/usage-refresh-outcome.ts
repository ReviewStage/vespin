import { CREDENTIAL_WORDS } from "@repo/features/agent-credentials-model";
import type { SubscriptionKeySummary } from "@repo/features/provider-key-wire";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { STATUS_TONE } from "@repo/ui";
import type { ActResult } from "../act.js";
import type { ShownFailure } from "../failure-report.js";
import type { ToastNotice } from "../toast.js";

type UsageRefreshAnswer = ActResult<typeof ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE>;

const REFRESHED: ToastNotice = {
  words: CREDENTIAL_WORDS.USAGE_REFRESHED,
  replayUnmasked: true,
  tone: STATUS_TONE.COMPLETE,
};

function failedWith(failure: Omit<ShownFailure, "surface" | "act">): ToastNotice {
  return {
    words: CREDENTIAL_WORDS.REFRESH_USAGE_FAILED,
    replayUnmasked: true,
    tone: STATUS_TONE.DANGER,
    failure: {
      surface: FAILURE_SURFACE.ACT,
      act: ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE,
      ...failure,
    },
  };
}

function heardSince(
  answer: Exclude<UsageRefreshAnswer, { readonly failure: unknown }>,
  plan: SubscriptionKeySummary,
): boolean {
  const heardAt = answer.subscriptions?.find((one) => one.id === plan.id)?.usageHeardAt;

  return heardAt !== undefined && heardAt > (plan.usageHeardAt ?? Number.NEGATIVE_INFINITY);
}

export function usageRefreshFailed(cause: unknown): ToastNotice {
  return failedWith({ cause });
}

export function usageRefreshAnswered(
  answer: UsageRefreshAnswer,
  plan: SubscriptionKeySummary,
): ToastNotice {
  if ("failure" in answer) return usageRefreshFailed(answer);

  if (heardSince(answer, plan)) return REFRESHED;

  return failedWith({ cause: FAILURE_CONDITION.REFUSED, refused: true });
}
