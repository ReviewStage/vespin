import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase, WorkspaceDatabase } from "@repo/database/core/scoped-db";
import type { OrganizationRefused } from "@repo/database/models/workspace-seams";
import type { WorkspaceRole } from "@repo/features/workspace-wire";
import { type Cause, Effect } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { workspaceAnnotated } from "../observability/request-workspace.js";

const ALREADY_INVITED_CODES: ReadonlySet<string> = new Set([
  "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION",
  "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION",
]);

export function pluginCallOrRefused<A, R>(
  write: Effect.Effect<A, OrganizationRefused | Cause.UnknownError, R>,
): Effect.Effect<A, HostedRefusal, R> {
  return Effect.catchTag(
    write,
    "UnknownError",
    () =>
      Effect.andThen(
        Effect.logWarning("Member write failed: UnknownError"),
        Effect.fail(HOSTED_REFUSAL.UNAVAILABLE),
      ),
    (refused): Effect.Effect<never, HostedRefusal> => {
      if (refused.status === HOSTED_HTTP_STATUS.UNAUTHORIZED) {
        return Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
      }

      return Effect.fail(
        refused.code !== undefined && ALREADY_INVITED_CODES.has(refused.code)
          ? HOSTED_REFUSAL.ALREADY_INVITED
          : HOSTED_REFUSAL.NOT_PERMITTED,
      );
    },
  );
}

const roleHeld = Effect.fn("web/workspaceAs")(function* <Role extends WorkspaceRole>(
  db: MemberDatabase,
  workspaceId: string,
  role: Role,
): Effect.fn.Return<WorkspaceDatabase<Role>, HostedRefusal, DatabaseServices> {
  return yield* db.requireRole(workspaceId, role).pipe(
    Effect.catchTags(
      {
        WorkspaceUnreached: () => Effect.fail(HOSTED_REFUSAL.NOT_FOUND),
        WorkspaceRoleRequired: () => Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED),
      },
      (failure) => hostedStoreOrUnavailable(Effect.fail(failure)),
    ),
  );
});

export const workspaceAs = /* @__PURE__ */ Effect.fnUntraced(function* <Role extends WorkspaceRole>(
  db: MemberDatabase,
  workspaceId: string,
  role: Role,
): Effect.fn.Return<WorkspaceDatabase<Role>, HostedRefusal, DatabaseServices> {
  const scoped = yield* roleHeld(db, workspaceId, role);
  yield* workspaceAnnotated(scoped.workspace.id);

  return scoped;
});
