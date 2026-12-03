/**
 * workspace-environment.ts -- a workspace's environment variables' live read bound: its one statement, the tables it reads, the topics that wake it, who it admits, and each config's value beside it.
 *
 * Each variable's name, whether it is a secret, and when and by whom it was
 * added and last changed, the names as their accounts hold them now, null
 * where the account is gone or the variable predates who set it being kept;
 * none at all once the reader is no member of the workspace, so a
 * subscription stays bound to the rule its endpoint checked
 * (`WORKSPACE_ENVIRONMENT_READ`). A value is sealed at rest, which no
 * statement can open, so each config's value is opened as the list opens it
 * and answered beside the rows (`workspaceConfigValues`), the reader's
 * membership held in the statement that reads them, since a held poll reads
 * them after its wait; a secret's is never opened, as no one is ever
 * answered it. Note that a value set again moves
 * the row's `updated_at`, so the digest moves and the value beside it is
 * read again.
 *
 * It is woken on the workspace's environment topic by a variable added, set
 * again, made secret, or deleted, and on the reader's own by their
 * membership made or ended, which decides whether they read it at all.
 */

import { queryBuilder } from "@repo/database/core/query";
import { workspaceReachableBy } from "@repo/database/models/workspace-store";
import { user } from "@repo/database/schemas/auth";
import { workspaceEnvironmentVariable as variable } from "@repo/database/schemas/workspace-environment-variable";
import { TOPIC } from "@repo/database/sync/notification";
import { memberSync, workspaceEnvironmentVariableSync } from "@repo/database/sync/tables";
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
  reads: [workspaceEnvironmentVariableSync, memberSync],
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
      // Note that a deployment holding no ring answers no config's value, as the list answers none.
      const ring = Option.getOrUndefined(yield* Effect.option(hostedKeyRing));

      return { configs: yield* workspaceConfigValues(ring, params.userId, params.workspaceId) };
    }),
});
