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
    status: handle(hostedOperations["billing.status"], function* ({ input, db }) {
      return yield* billingStatus(db, input.workspaceId);
    }),

    members: handle(hostedOperations["billing.members"], function* ({ input, db }) {
      return yield* billingMemberUsage(db, input.workspaceId);
    }),

    daily: handle(hostedOperations["billing.daily"], function* ({ input, db }) {
      return yield* billingDailyUsage(db, input.workspaceId, input.month);
    }),

    breakdown: handle(hostedOperations["billing.breakdown"], function* ({ input, db }) {
      return yield* billingBreakdown(db, input.workspaceId, input.month);
    }),

    tokens: handle(hostedOperations["billing.tokens"], function* ({ input, db }) {
      return yield* billingTokens(db, input.workspaceId, input);
    }),

    activity: handle(hostedOperations["billing.activity"], function* ({ input, db }) {
      return yield* billingActivity(db, input.workspaceId, input);
    }),

    setup: handle(hostedOperations["billing.setup"], function* ({ input, db }) {
      return yield* billingSetup(db, input.workspaceId);
    }),

    portal: handle(hostedOperations["billing.portal"], function* ({ input, db }) {
      return yield* billingPortal(db, input.workspaceId);
    }),
  });
}
