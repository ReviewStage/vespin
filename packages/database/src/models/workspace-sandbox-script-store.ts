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
import { and, asc, eq, isNotNull, or, type SQL, sql } from "drizzle-orm";
import { Effect, type Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import type { ManagedWorkspaceDatabase, WorkspaceDatabase } from "../core/scoped-db.js";
import { githubRepository } from "../schemas/github-repository.js";
import { workspaceRepository as home } from "../schemas/workspace-repository.js";
import {
  workspaceInstallScript as install,
  workspaceRepositoryRunAction as runAction,
  workspaceRepositorySetup as setup,
} from "../schemas/workspace-sandbox-script.js";
import { InstantColumnSchema } from "./columns.js";
import { repositoryIdNamed } from "./repository-ids.js";
import { openWorkspaceRepository, type RepositoryUnregistered } from "./workspace-repositories.js";

type ScriptEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const InstallSchema = Schema.Struct({ script: Schema.String, updatedAt: InstantColumnSchema });

export type WorkspaceInstallScript = typeof InstallSchema.Type;

const KindSchema = Schema.Literals(Object.values(REPOSITORY_SCRIPT_KIND));

const SetupSchema = Schema.Struct({
  repository: Schema.String,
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
        .select({
          repository: githubRepository.fullName,
          script: home.setupScript,
          updatedAt: sql`coalesce(${home.setupUpdatedAt}, ${home.updatedAt})`,
        })
        .from(home)
        .innerJoin(githubRepository, eq(githubRepository.id, home.githubRepositoryId))
        .where(and(eq(home.organizationId, organizationId), isNotNull(home.setupScript)))
        .orderBy(asc(sql`lower(${githubRepository.fullName})`)),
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

const SetupWriteSchema = Schema.Struct({
  ...ScriptWriteSchema.fields,
  ...RepositoryKeySchema.fields,
});

const writeScript = SqlSchema.void({
  Request: Schema.Struct({
    id: Schema.String,
    kind: KindSchema,
    script: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ id, kind, script, now }) =>
    Database.use((db) =>
      db
        .update(home)
        .set(
          kind === REPOSITORY_SCRIPT_KIND.SETUP
            ? { setupScript: script, setupUpdatedAt: now }
            : { archiveScript: script },
        )
        .where(eq(home.id, id)),
    ),
});

const clearScript = SqlSchema.findAll({
  Request: RepositoryKeySchema,
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ organizationId, repository, kind }) => {
    const isSetup = kind === REPOSITORY_SCRIPT_KIND.SETUP;

    return Database.use((db) =>
      db
        .update(home)
        .set(isSetup ? { setupScript: null, setupUpdatedAt: null } : { archiveScript: null })
        .where(
          and(
            eq(home.organizationId, organizationId),
            eq(home.githubRepositoryId, repositoryIdNamed(repository)),
            isNotNull(isSetup ? home.setupScript : home.archiveScript),
          ),
        )
        .returning({ id: home.id }),
    );
  },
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

const deleteSetup = SqlSchema.void({
  Request: RepositoryKeySchema,
  execute: ({ organizationId, repository, kind }) =>
    Database.use((db) => db.delete(setup).where(namedRepository(organizationId, repository, kind))),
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
  repository: githubRepository.fullName,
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
        .innerJoin(home, eq(home.id, runAction.workspaceRepositoryId))
        .innerJoin(githubRepository, eq(githubRepository.id, home.githubRepositoryId))
        .where(eq(home.organizationId, organizationId))
        .orderBy(asc(sql`lower(${githubRepository.fullName})`), asc(runAction.position)),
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
        .innerJoin(home, eq(home.id, runAction.workspaceRepositoryId))
        .innerJoin(githubRepository, eq(githubRepository.id, home.githubRepositoryId))
        .where(
          and(
            eq(home.organizationId, organizationId),
            eq(home.githubRepositoryId, repositoryIdNamed(repository)),
          ),
        )
        .orderBy(asc(runAction.position)),
    ),
});

const deleteRunActions = SqlSchema.void({
  Request: Schema.Struct({ ...RunActionsKeySchema.fields, workspaceRepositoryId: Schema.String }),
  execute: ({ organizationId, repository, workspaceRepositoryId }) =>
    Database.use((db) =>
      db
        .delete(runAction)
        .where(
          or(
            eq(runAction.workspaceRepositoryId, workspaceRepositoryId),
            namedRunActions(organizationId, repository),
          ),
        ),
    ),
});

const insertRunAction = SqlSchema.findAll({
  Result: Schema.Struct({ id: Schema.String }),
  Request: Schema.Struct({
    ...RunActionsKeySchema.fields,
    id: Schema.optionalKey(Schema.String),
    workspaceRepositoryId: Schema.String,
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
  db: WorkspaceDatabase,
): ScriptEffect<readonly WorkspaceRepositorySetup[]> {
  return findSetups(db.workspace.id);
}

export function setInstallScript(
  db: ManagedWorkspaceDatabase,
  script: string,
  now: Date,
): ScriptEffect<void> {
  return upsertInstall({ organizationId: db.workspace.id, script, now });
}

export function removeInstallScript(db: ManagedWorkspaceDatabase): ScriptEffect<boolean> {
  return Effect.map(deleteInstall(db.workspace.id), (rows) => rows.length > 0);
}

export const setRepositorySetup = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: ManagedWorkspaceDatabase,
  repository: string,
  kind: RepositoryScriptKind,
  script: string,
  now: Date,
): Effect.fn.Return<void, StoreFailure | RepositoryUnregistered, DatabaseServices> {
  const organizationId = db.workspace.id;
  const write = { organizationId, repository, kind, script, now };

  yield* inTransaction(
    Effect.gen(function* () {
      const id = yield* openWorkspaceRepository(db, repository, now);
      yield* writeScript({ id, kind, script, now });
      const updated = yield* updateSetup(write);

      if (updated.length === 0) yield* insertSetup(write);
    }),
  );
});

export function removeRepositorySetup(
  db: ManagedWorkspaceDatabase,
  repository: string,
  kind: RepositoryScriptKind,
): ScriptEffect<boolean> {
  const organizationId = db.workspace.id;

  return inTransaction(
    Effect.gen(function* () {
      const cleared = yield* clearScript({ organizationId, repository, kind });
      yield* deleteSetup({ organizationId, repository, kind });

      return cleared.length > 0;
    }),
  );
}

export function listRunActions(db: WorkspaceDatabase): ScriptEffect<readonly WorkspaceRunAction[]> {
  return findRunActions(db.workspace.id);
}

export function readRunActions(
  organizationId: string,
  repository: string,
): ScriptEffect<readonly WorkspaceRunAction[]> {
  return findRepositoryRunActions({ organizationId, repository });
}

export const editRunActions = <E, R>(
  db: ManagedWorkspaceDatabase,
  repository: string,
  edit: (standing: readonly WorkspaceRunAction[]) => Effect.Effect<readonly RunActionWrite[], E, R>,
  now: Date,
): Effect.Effect<
  readonly string[],
  StoreFailure | RepositoryUnregistered | E,
  DatabaseServices | R
> =>
  Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const organizationId = db.workspace.id;
        yield* client`select pg_advisory_xact_lock(hashtext(${organizationId}), hashtext(lower(${repository})))`;
        const standing = yield* findRepositoryRunActions({ organizationId, repository });
        const actions = yield* edit(standing);

        const stamped = new Date(
          Math.max(now.getTime(), ...standing.map((row) => row.updatedAt.getTime() + 1)),
        );

        const keepable = new Set(standing.map((row) => row.id));

        const workspaceRepositoryId = yield* openWorkspaceRepository(db, repository, stamped);

        yield* deleteRunActions({ organizationId, repository, workspaceRepositoryId });

        let defaulted = false;
        const ids: string[] = [];

        for (const [position, action] of actions.entries()) {
          const keeps = action.id !== undefined && keepable.delete(action.id);

          const inserted = yield* insertRunAction({
            organizationId,
            repository,
            workspaceRepositoryId,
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
  db: ManagedWorkspaceDatabase,
  repository: string,
  actions: readonly RunActionWrite[],
  now: Date,
): Effect.Effect<void, StoreFailure | RepositoryUnregistered, DatabaseServices> {
  return Effect.asVoid(editRunActions(db, repository, () => Effect.succeed(actions), now));
}
