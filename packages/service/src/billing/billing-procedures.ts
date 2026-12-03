import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  billingActivity,
  billingBreakdown,
  billingDailyUsage,
  billingMemberUsage,
  billingPortal,
  billingSetup,
  billingStatus,
  billingTokens,
} from "./billing.js";

export interface BillingProcedureSeams {
  resolveUserId: UserIdResolver;
}

export function billingProcedures(seams: BillingProcedureSeams) {
  const signedIn = hosted.billing.use(accountMiddleware(seams.resolveUserId));

  return {
    status: signedIn.status.effect(function* ({ input, context: { userId } }) {
      return yield* billingStatus(userId, input.workspaceId);
    }),

    members: signedIn.members.effect(function* ({ input, context: { userId } }) {
      return yield* billingMemberUsage(userId, input.workspaceId);
    }),

    daily: signedIn.daily.effect(function* ({ input, context: { userId } }) {
      return yield* billingDailyUsage(userId, input.workspaceId, input.month);
    }),

    breakdown: signedIn.breakdown.effect(function* ({ input, context: { userId } }) {
      return yield* billingBreakdown(userId, input.workspaceId, input.month);
    }),

    tokens: signedIn.tokens.effect(function* ({ input, context: { userId } }) {
      return yield* billingTokens(userId, input.workspaceId, input.month);
    }),

    activity: signedIn.activity.effect(function* ({ input, context: { userId } }) {
      return yield* billingActivity(userId, input.workspaceId, input.month);
    }),

    setup: signedIn.setup.effect(function* ({ input, context: { userId } }) {
      return yield* billingSetup(userId, input.workspaceId);
    }),

    portal: signedIn.portal.effect(function* ({ input, context: { userId } }) {
      return yield* billingPortal(userId, input.workspaceId);
    }),
  };
}
