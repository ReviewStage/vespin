import {
  CUSTOM_MCP_SERVERS_GRADUATED_AT,
  GEMINI_GRADUATED_AT,
  GRADUATED_WORKSPACE_EXPERIMENT,
  type GraduatedWorkspaceExperiment,
  HARNESS_SWITCH_GRADUATED_AT,
  isExperiment,
  isWorkspaceExperiment,
  WORKSPACE_EXPERIMENT_LIST,
  type WorkspaceExperiment,
} from "@repo/settings";
import { and, eq, ne, notInArray, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { member, organization } from "../schemas/auth.js";
import { workspaceExperiment } from "../schemas/workspace-experiment.js";
import { InstantColumnSchema } from "./columns.js";

const SERVED_ON = [
  { experiment: GRADUATED_WORKSPACE_EXPERIMENT.HARNESS_SWITCH, at: HARNESS_SWITCH_GRADUATED_AT },
  { experiment: GRADUATED_WORKSPACE_EXPERIMENT.GEMINI, at: GEMINI_GRADUATED_AT },
  {
    experiment: GRADUATED_WORKSPACE_EXPERIMENT.CUSTOM_MCP_SERVERS,
    at: CUSTOM_MCP_SERVERS_GRADUATED_AT,
  },
] as const;

function servedOnEverywhere({ experiment, at }: (typeof SERVED_ON)[number]) {
  return queryBuilder
    .select({
      organizationId: organization.id,
      experiment: sql<GraduatedWorkspaceExperiment>`${experiment}::text`.as("experiment"),
      on: sql<boolean>`true`.as("on"),
      changedBy: sql<string | null>`null::text`.as("changed_by"),
      changedAt: sql<Date>`${new Date(at).toISOString()}::timestamptz`.as("changed_at"),
    })
    .from(organization);
}

export const SERVED_EXPERIMENT_ROWS = queryBuilder
  .select({
    organizationId: workspaceExperiment.organizationId,
    experiment: workspaceExperiment.experiment,
    on: workspaceExperiment.on,
    changedBy: workspaceExperiment.changedBy,
    changedAt: workspaceExperiment.changedAt,
  })
  .from(workspaceExperiment)
  .where(
    notInArray(
      workspaceExperiment.experiment,
      SERVED_ON.map((served) => served.experiment),
    ),
  )
  .unionAll(servedOnEverywhere(SERVED_ON[0]))
  .unionAll(servedOnEverywhere(SERVED_ON[1]))
  .unionAll(servedOnEverywhere(SERVED_ON[2]))
  .as("served_experiment");

export interface WorkspaceExperimentStanding {
  readonly experiment: WorkspaceExperiment;
  readonly on: boolean;
  readonly changedBy: string | undefined;
  readonly changedAt: Date;
}

export interface WorkspaceExperimentChange {
  readonly organizationId: string;
  readonly experiment: WorkspaceExperiment;
  readonly on: boolean;
  readonly by: string;
}

const StandingRowSchema = Schema.Struct({
  experiment: Schema.String,
  on: Schema.Boolean,
  changedBy: Schema.NullOr(Schema.String),
  changedAt: InstantColumnSchema,
});

const WorkspaceExperimentSchema = Schema.Literals(WORKSPACE_EXPERIMENT_LIST);

const findStandings = SqlSchema.findAll({
  Request: Schema.String,
  Result: StandingRowSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({
          experiment: workspaceExperiment.experiment,
          on: workspaceExperiment.on,
          changedBy: workspaceExperiment.changedBy,
          changedAt: workspaceExperiment.changedAt,
        })
        .from(workspaceExperiment)
        .where(eq(workspaceExperiment.organizationId, organizationId)),
    ),
});

const findOn = SqlSchema.findAll({
  Request: Schema.Struct({ organizationId: Schema.String, experiment: WorkspaceExperimentSchema }),
  Result: Schema.Struct({ on: Schema.Boolean }),
  execute: ({ organizationId, experiment }) =>
    Database.use((db) =>
      db
        .select({ on: workspaceExperiment.on })
        .from(workspaceExperiment)
        .where(
          and(
            eq(workspaceExperiment.organizationId, organizationId),
            eq(workspaceExperiment.experiment, experiment),
          ),
        )
        .limit(1),
    ),
});

const findOnForMember = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, experiment: WorkspaceExperimentSchema }),
  Result: Schema.Struct({ on: Schema.Boolean }),
  execute: ({ userId, experiment }) =>
    Database.use((db) =>
      db
        .select({ on: workspaceExperiment.on })
        .from(workspaceExperiment)
        .innerJoin(member, eq(member.organizationId, workspaceExperiment.organizationId))
        .where(
          and(
            eq(member.userId, userId),
            eq(workspaceExperiment.experiment, experiment),
            eq(workspaceExperiment.on, true),
          ),
        )
        .limit(1),
    ),
});

const upsertStanding = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    experiment: WorkspaceExperimentSchema,
    on: Schema.Boolean,
    by: Schema.String,
    now: Schema.Date,
  }),
  Result: TxidRowSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(workspaceExperiment)
        .values({
          organizationId: write.organizationId,
          experiment: write.experiment,
          on: write.on,
          changedBy: write.by,
          changedAt: write.now,
        })
        .onConflictDoUpdate({
          target: [workspaceExperiment.organizationId, workspaceExperiment.experiment],
          set: { on: write.on, changedBy: write.by, changedAt: write.now },
          setWhere: ne(workspaceExperiment.on, write.on),
        })
        .returning(TXID_RETURNING),
    ),
});

export function workspaceExperimentsOf(
  organizationId: string,
): Effect.Effect<readonly WorkspaceExperimentStanding[], StoreFailure, DatabaseServices> {
  return Effect.map(findStandings(organizationId), (rows) =>
    rows.flatMap(({ experiment, on, changedBy, changedAt }) =>
      isExperiment(experiment) && isWorkspaceExperiment(experiment)
        ? [{ experiment, on, changedBy: changedBy ?? undefined, changedAt }]
        : [],
    ),
  );
}

export function graduatedOnSince(
  organizationId: string,
  experiment: GraduatedWorkspaceExperiment,
): Effect.Effect<Option.Option<Date>, StoreFailure, DatabaseServices> {
  return Effect.map(findStandings(organizationId), (rows) =>
    Option.fromUndefinedOr(rows.find((row) => row.experiment === experiment && row.on)).pipe(
      Option.map((row) => row.changedAt),
    ),
  );
}

export function workspaceExperimentOn(
  organizationId: string,
  experiment: WorkspaceExperiment,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(findOn({ organizationId, experiment }), (rows) => rows[0]?.on === true);
}

export function experimentOnInAnyWorkspaceOf(
  userId: string,
  experiment: WorkspaceExperiment,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.map(findOnForMember({ userId, experiment }), (rows) => rows.length > 0);
}

export function setWorkspaceExperiment(
  change: WorkspaceExperimentChange,
): Effect.Effect<{ readonly txid: string | undefined }, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const rows = yield* upsertStanding({ ...change, now });

    return { txid: rows[0]?.txid };
  });
}
