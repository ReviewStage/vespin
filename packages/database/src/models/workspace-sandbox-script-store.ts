import {
  type LooseTaskSectionIcon,
  looseTaskSectionIconSchema,
} from "@repo/features/task-section-wire";
import {
  REPOSITORY_SCRIPT_KIND,
  type RepositoryScriptKind,
  RUN_ACTION_AVAILABILITY,
  type RunActionAvailability,
} from "@repo/features/workspace-sandbox-setup-wire";
import { and, asc, eq, type SQL, sql } from "drizzle-orm";
import { Effect, type Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { workspacePreference as preference } from "../schemas/workspace-preference.js";
import {
  workspaceInstallScript as install,
  workspaceRepositoryRunAction as runAction,
  workspaceRepositorySetup as setup,
} from "../schemas/workspace-sandbox-script.js";
import { InstantColumnSchema } from "./columns.js";

type ScriptEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const InstallSchema = Schema.Struct({ script: Schema.String, updatedAt: InstantColumnSchema });

export type WorkspaceInstallScript = typeof InstallSchema.Type;

const KindSchema = Schema.Literals(Object.values(REPOSITORY_SCRIPT_KIND));

const SetupSchema = Schema.Struct({
  repository: Schema.String,
  kind: KindSchema,
  script: Schema.String,
  updatedAt: InstantColumnSchema,
});

export type WorkspaceRepositorySetup = typeof SetupSchema.Type;

const RepositoryKeySchema = Schema.Struct({
  organizationId: Schema.String,
  repository: Schema.String,
  kind: KindSchema,
});

const ScriptWriteSchema = Schema.Struct({
  organizationId: Schema.String,
  script: Schema.String,
  now: Schema.Date,
});

function namedRepository(
  organizationId: string,
  repository: string,
  kind: RepositoryScriptKind,
): SQL | undefined {
  return and(
    eq(setup.organizationId, organizationId),
    sql`lower(${setup.repository}) = lower(${repository})`,
    eq(setup.kind, kind),
  );
}

const SETUP_COLUMNS = {
  repository: setup.repository,
  kind: setup.kind,
  script: setup.script,
  updatedAt: setup.updatedAt,
};

const findInstall = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: InstallSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ script: install.script, updatedAt: install.updatedAt })
        .from(install)
        .where(eq(install.organizationId, organizationId)),
    ),
});

const findSetups = SqlSchema.findAll({
  Request: Schema.String,
  Result: SetupSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select(SETUP_COLUMNS)
        .from(setup)
        .where(eq(setup.organizationId, organizationId))
        .orderBy(asc(sql`lower(${setup.repository})`), asc(setup.kind)),
    ),
});

const findSetup = SqlSchema.findOneOption({
  Request: RepositoryKeySchema,
  Result: SetupSchema,
  execute: ({ organizationId, repository, kind }) =>
    Database.use((db) =>
      db
        .select(SETUP_COLUMNS)
        .from(setup)
        .where(namedRepository(organizationId, repository, kind)),
    ),
});

const upsertInstall = SqlSchema.void({
  Request: ScriptWriteSchema,
  execute: ({ organizationId, script, now }) =>
    Database.use((db) =>
      db
        .insert(install)
        .values({ organizationId, script, createdAt: now, updatedAt: now })
        .onConflictDoUpdate({ target: install.organizationId, set: { script, updatedAt: now } }),
    ),
});

const deleteInstall = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .delete(install)
        .where(eq(install.organizationId, organizationId))
        .returning({ organizationId: install.organizationId }),
    ),
});

const upsertPreferredInstall = SqlSchema.void({
  Request: ScriptWriteSchema,
  execute: ({ organizationId, script, now }) => {
    const saved = { installScript: script, installScriptSavedAt: now, updatedAt: now };

    return Database.use((db) =>
      db
        .insert(preference)
        .values({ organizationId, ...saved })
        .onConflictDoUpdate({ target: preference.organizationId, set: saved }),
    );
  },
});

const clearPreferredInstall = SqlSchema.void({
  Request: Schema.String,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .update(preference)
        .set({ installScript: null, installScriptSavedAt: null, updatedAt: sql`now()` })
        .where(eq(preference.organizationId, organizationId)),
    ),
});

const SetupWriteSchema = Schema.Struct({
  ...ScriptWriteSchema.fields,
  ...RepositoryKeySchema.fields,
});

const updateSetup = SqlSchema.findAll({
  Request: SetupWriteSchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ organizationId, repository, kind, script, now }) =>
    Database.use((db) =>
      db
        .update(setup)
        .set({ repository, script, updatedAt: now })
        .where(namedRepository(organizationId, repository, kind))
        .returning({ id: setup.id }),
    ),
});

const insertSetup = SqlSchema.void({
  Request: SetupWriteSchema,
  execute: ({ organizationId, repository, kind, script, now }) =>
    Database.use((db) =>
      db
        .insert(setup)
        .values({ organizationId, repository, kind, script, createdAt: now, updatedAt: now }),
    ),
});

const deleteSetup = SqlSchema.findAll({
  Request: RepositoryKeySchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ organizationId, repository, kind }) =>
    Database.use((db) =>
      db
        .delete(setup)
        .where(namedRepository(organizationId, repository, kind))
        .returning({ id: setup.id }),
    ),
});

const RunActionSchema = Schema.Struct({
  id: Schema.String,
  repository: Schema.String,
  label: Schema.String,
  command: Schema.String,
  icon: Schema.NullOr(looseTaskSectionIconSchema),
  isDefault: Schema.Boolean,
  availableIn: Schema.Literals(Object.values(RUN_ACTION_AVAILABILITY)),
  updatedAt: InstantColumnSchema,
});

export type WorkspaceRunAction = typeof RunActionSchema.Type;

export interface RunActionWrite {
  readonly id?: string | undefined;
  readonly label: string;
  readonly command: string;
  readonly icon?: LooseTaskSectionIcon | undefined;
  readonly isDefault?: boolean | undefined;
  readonly availableIn?: RunActionAvailability | undefined;
}

const RUN_ACTION_COLUMNS = {
  id: runAction.id,
  repository: runAction.repository,
  label: runAction.label,
  command: runAction.command,
  icon: runAction.icon,
  isDefault: runAction.isDefault,
  availableIn: runAction.availableIn,
  updatedAt: runAction.updatedAt,
};

const RunActionsKeySchema = Schema.Struct({
  organizationId: Schema.String,
  repository: Schema.String,
});

function namedRunActions(organizationId: string, repository: string): SQL | undefined {
  return and(
    eq(runAction.organizationId, organizationId),
    sql`lower(${runAction.repository}) = lower(${repository})`,
  );
}

const findRunActions = SqlSchema.findAll({
  Request: Schema.String,
  Result: RunActionSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select(RUN_ACTION_COLUMNS)
        .from(runAction)
        .where(eq(runAction.organizationId, organizationId))
        .orderBy(asc(sql`lower(${runAction.repository})`), asc(runAction.position)),
    ),
});

const findRepositoryRunActions = SqlSchema.findAll({
  Request: RunActionsKeySchema,
  Result: RunActionSchema,
  execute: ({ organizationId, repository }) =>
    Database.use((db) =>
      db
        .select(RUN_ACTION_COLUMNS)
        .from(runAction)
        .where(namedRunActions(organizationId, repository))
        .orderBy(asc(runAction.position)),
    ),
});

const deleteRunActions = SqlSchema.void({
  Request: RunActionsKeySchema,
  execute: ({ organizationId, repository }) =>
    Database.use((db) => db.delete(runAction).where(namedRunActions(organizationId, repository))),
});

const insertRunAction = SqlSchema.findAll({
  Result: Schema.Struct({ id: Schema.String }),
  Request: Schema.Struct({
    ...RunActionsKeySchema.fields,
    id: Schema.optionalKey(Schema.String),
    position: Schema.Number,
    label: Schema.String,
    command: Schema.String,
    icon: Schema.NullOr(looseTaskSectionIconSchema),
    isDefault: Schema.Boolean,
    availableIn: Schema.Literals(Object.values(RUN_ACTION_AVAILABILITY)),
    now: Schema.Date,
  }),
  execute: ({ now, ...row }) =>
    Database.use((db) =>
      db
        .insert(runAction)
        .values({ ...row, createdAt: now, updatedAt: now })
        .returning({ id: runAction.id }),
    ),
});

export function readInstallScript(
  organizationId: string,
): ScriptEffect<Option.Option<WorkspaceInstallScript>> {
  return findInstall(organizationId);
}

export function listRepositorySetups(
  organizationId: string,
): ScriptEffect<readonly WorkspaceRepositorySetup[]> {
  return findSetups(organizationId);
}

export function readRepositorySetup(
  organizationId: string,
  repository: string,
  kind: RepositoryScriptKind,
): ScriptEffect<Option.Option<WorkspaceRepositorySetup>> {
  return findSetup({ organizationId, repository, kind });
}

export function setInstallScript(
  organizationId: string,
  script: string,
  now: Date,
): ScriptEffect<void> {
  const write = { organizationId, script, now };

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(Effect.andThen(upsertInstall(write), upsertPreferredInstall(write))),
  );
}

export function removeInstallScript(organizationId: string): ScriptEffect<boolean> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const removed = yield* deleteInstall(organizationId);
        yield* clearPreferredInstall(organizationId);

        return removed.length > 0;
      }),
    ),
  );
}

export const setRepositorySetup = /* @__PURE__ */ Effect.fnUntraced(function* (
  organizationId: string,
  repository: string,
  kind: RepositoryScriptKind,
  script: string,
  now: Date,
): Effect.fn.Return<void, StoreFailure, DatabaseServices> {
  const write = { organizationId, repository, kind, script, now };
  const updated = yield* updateSetup(write);

  if (updated.length > 0) return;
  yield* insertSetup(write);
});

export function removeRepositorySetup(
  organizationId: string,
  repository: string,
  kind: RepositoryScriptKind,
): ScriptEffect<boolean> {
  return Effect.map(deleteSetup({ organizationId, repository, kind }), (rows) => rows.length > 0);
}

export function listRunActions(
  organizationId: string,
): ScriptEffect<readonly WorkspaceRunAction[]> {
  return findRunActions(organizationId);
}

export function readRunActions(
  organizationId: string,
  repository: string,
): ScriptEffect<readonly WorkspaceRunAction[]> {
  return findRepositoryRunActions({ organizationId, repository });
}

export const editRunActions = <E, R>(
  organizationId: string,
  repository: string,
  edit: (standing: readonly WorkspaceRunAction[]) => Effect.Effect<readonly RunActionWrite[], E, R>,
  now: Date,
): Effect.Effect<readonly string[], StoreFailure | E, DatabaseServices | R> =>
  Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client`select pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(lower(${repository})))`;
        const standing = yield* findRepositoryRunActions({ organizationId, repository });
        const actions = yield* edit(standing);

        const stamped = new Date(
          Math.max(now.getTime(), ...standing.map((row) => row.updatedAt.getTime() + 1)),
        );

        const keepable = new Set(standing.map((row) => row.id));
        yield* deleteRunActions({ organizationId, repository });
        let defaulted = false;
        const ids: string[] = [];

        for (const [position, action] of actions.entries()) {
          const keeps = action.id !== undefined && keepable.delete(action.id);

          const inserted = yield* insertRunAction({
            organizationId,
            repository,
            position,
            label: action.label,
            command: action.command,
            icon: action.icon ?? null,
            isDefault: action.isDefault === true && !defaulted,
            availableIn: action.availableIn ?? RUN_ACTION_AVAILABILITY.BOTH,
            now: stamped,
            ...(keeps && action.id !== undefined && { id: action.id }),
          });

          ids.push(...inserted.map((row) => row.id));
          defaulted ||= action.isDefault === true;
        }

        return ids;
      }),
    ),
  );

export function setRunActions(
  organizationId: string,
  repository: string,
  actions: readonly RunActionWrite[],
  now: Date,
): ScriptEffect<void> {
  return Effect.asVoid(
    editRunActions(organizationId, repository, () => Effect.succeed(actions), now),
  );
}
