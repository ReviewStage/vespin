import { queryBuilder } from "@repo/database/core/query";
import { workspaceReachableBy } from "@repo/database/models/workspace-store";
import { user } from "@repo/database/schemas/auth";
import { workspaceEnvironmentVariable as variable } from "@repo/database/schemas/workspace-environment-variable";
import { TOPIC } from "@repo/database/sync/notification";
import { memberSync, userSync, workspaceEnvironmentVariableSync } from "@repo/database/sync/tables";
import { WORKSPACE_ENVIRONMENT_READ } from "@repo/features/workspace-environment-live";
import { and, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Option } from "effect";
import { hostedKeyRing } from "../../orpc/base.js";
import { workspaceConfigValues } from "../../workspace-environment/workspace-environment.js";
import { bindLiveRead, liveRowsStatement, outerJoined } from "../live-read-binding.js";
import { admitWorkspaceMember } from "./workspace-member.js";

const creator = alias(user, "creator");
const updater = alias(user, "updater");

export const workspaceEnvironmentRead = bindLiveRead(WORKSPACE_ENVIRONMENT_READ, {
  reads: [workspaceEnvironmentVariableSync, memberSync, userSync],
  topics: ({ userId, workspaceId }) => [
    [TOPIC.WORKSPACE_ENVIRONMENT, workspaceId],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, workspaceId }) => ({
    variables: liveRowsStatement(
      WORKSPACE_ENVIRONMENT_READ.parts.variables,
      {
        ordered: false,
        columns: {
          name: variable.name,
          secret: variable.secret,
          createdById: outerJoined(creator.id),
          createdByName: outerJoined(creator.name),
          updatedById: outerJoined(updater.id),
          updatedByName: outerJoined(updater.name),
        },
        instants: { createdAt: variable.createdAt, updatedAt: variable.updatedAt },
      },
      (selection) =>
        queryBuilder
          .select(selection)
          .from(variable)
          .leftJoin(creator, eq(creator.id, variable.createdBy))
          .leftJoin(updater, eq(updater.id, variable.updatedBy))
          .where(
            and(
              eq(variable.organizationId, workspaceId),
              workspaceReachableBy(userId, workspaceId),
            ),
          ),
    ),
  }),
  admit: admitWorkspaceMember,
  beside: ({ params }) =>
    Effect.gen(function* () {
      const ring = Option.getOrUndefined(yield* Effect.option(hostedKeyRing));

      return { configs: yield* workspaceConfigValues(ring, params.userId, params.workspaceId) };
    }),
});
