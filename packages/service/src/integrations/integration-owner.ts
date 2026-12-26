import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { homeWorkspaceOf } from "@repo/database/models/home-workspace";
import { reachesWorkspace } from "@repo/database/models/workspace-store";
import { Effect } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import type { IntegrationOwner } from "./integration-store.js";

export const askedIntegrationOwner = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  workspaceId: string | undefined,
): Effect.fn.Return<IntegrationOwner, HostedRefusal, DatabaseServices> {
  if (workspaceId !== undefined) {
    const member = yield* hostedStoreOrUnavailable(reachesWorkspace(db, workspaceId));

    if (!member) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return { organizationId: workspaceId, userId: db.userId };
  }

  const home = yield* hostedStoreOrUnavailable(homeWorkspaceOf(db.userId));

  if (home === undefined) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { organizationId: home, userId: db.userId };
});
