import { hostedOperations } from "@repo/features/contract";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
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

  return signedIn.router({
    status: handle(hostedOperations["billing.status"], function* ({ input, userId }) {
      return yield* billingStatus(userId, input.workspaceId);
    }),

    members: handle(hostedOperations["billing.members"], function* ({ input, userId }) {
      return yield* billingMemberUsage(userId, input.workspaceId);
    }),

    daily: handle(hostedOperations["billing.daily"], function* ({ input, userId }) {
      return yield* billingDailyUsage(userId, input.workspaceId, input.month);
    }),

    breakdown: handle(hostedOperations["billing.breakdown"], function* ({ input, userId }) {
      return yield* billingBreakdown(userId, input.workspaceId, input.month);
    }),

    tokens: handle(hostedOperations["billing.tokens"], function* ({ input, userId }) {
      return yield* billingTokens(userId, input.workspaceId, input);
    }),

    activity: handle(hostedOperations["billing.activity"], function* ({ input, userId }) {
      return yield* billingActivity(userId, input.workspaceId, input);
    }),

    setup: handle(hostedOperations["billing.setup"], function* ({ input, userId }) {
      return yield* billingSetup(userId, input.workspaceId);
    }),

    portal: handle(hostedOperations["billing.portal"], function* ({ input, userId }) {
      return yield* billingPortal(userId, input.workspaceId);
    }),
  });
}
