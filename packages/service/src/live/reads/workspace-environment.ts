import { memberDb } from "@repo/database/core/scoped-db";
import { user } from "@repo/database/schemas/auth";
import { workspaceEnvironmentVariable as variable } from "@repo/database/schemas/workspace-environment-variable";
import { TOPIC } from "@repo/database/sync/notification";
import { userSync, workspaceEnvironmentVariableSync } from "@repo/database/sync/tables";
import {
  WORKSPACE_ENVIRONMENT_READ,
  workspaceVariablesOf,
} from "@repo/features/workspace-environment-live";
import { eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import { keyRingIfHeld } from "../../orpc/base.js";
import { workspaceConfigValues } from "../../workspace-environment/workspace-config-values.js";
import { liveRowsStatement, outerJoined } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { type ServeArgs, serveRows } from "../serve.js";

const creator = alias(user, "creator");
const updater = alias(user, "updater");

export const workspaceEnvironmentServed = serveRows(
  WORKSPACE_ENVIRONMENT_READ,
  (db, { input: { workspaceId } }: ServeArgs<{ readonly workspaceId: string }>) =>
    (ordered) => ({
      variables: liveRowsStatement(
        WORKSPACE_ENVIRONMENT_READ.parts.variables,
        {
          ordered,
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
          db
            .selectWorkspaceVariables(selection, eq(variable.organizationId, workspaceId))
            .leftJoin(creator, eq(creator.id, variable.createdBy))
            .leftJoin(updater, eq(updater.id, variable.updatedBy)),
      ),
    }),
  {
    scope: { of: LIVE_SCOPE.WORKSPACE, id: "workspaceId" },
    reads: [workspaceEnvironmentVariableSync, userSync],
    topics: ({ userId, workspaceId }) => [
      [TOPIC.WORKSPACE_ENVIRONMENT, workspaceId],
      [TOPIC.ACCOUNT, userId],
    ],
    beside: ({ params }) =>
      Effect.gen(function* () {
        const ring = yield* keyRingIfHeld;

        const db = yield* memberDb(params.userId);

        return { configs: yield* workspaceConfigValues(ring, db, params.workspaceId) };
      }),
    input: ({ workspaceId }) => ({ workspaceId }),
    answer: ({ variables }, _now, { configs }) => workspaceVariablesOf(variables, configs),
  },
);

export const workspaceEnvironmentRead = workspaceEnvironmentServed.live;
