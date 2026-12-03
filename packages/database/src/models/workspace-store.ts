import { createHash, randomUUID } from "node:crypto";
import { pinnedPictureUrl } from "@repo/features/account-picture";
import { AGENT_MACHINE, MANAGER_ROLE } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { MANAGING_ROLES } from "@repo/features/workspace-role";
import {
  formerSlugsOf,
  PERSONAL_WORKSPACE_SLUG_PREFIX,
  RESERVED_WORKSPACE_SLUGS,
  roleOf,
  type Workspace as WireWorkspace,
  WORKSPACE_BOUNDS,
  WORKSPACE_PHOTO_TYPE,
  WORKSPACE_ROLE,
  type WorkspacePhoto,
  workspacePhotoOfDataUrl,
} from "@repo/features/workspace-wire";
import {
  and,
  asc,
  eq,
  exists,
  inArray,
  isNull,
  ne,
  notExists,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { type Cause, DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseClient,
  type DatabaseServices,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import { GITHUB_INSTALLATION_STATUS } from "../github-installation-vocabulary.js";
import { agentTable } from "../schemas/agent.js";
import { member, organization, user } from "../schemas/auth.js";
import { githubInstallation } from "../schemas/github-installation.js";
import { githubPersonalToken } from "../schemas/github-personal-token.js";
import { githubRepositoryRead } from "../schemas/github-repository-read.js";
import { personalWorkspace } from "../schemas/personal-workspace.js";
import { conversations } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { workspaceExperiment } from "../schemas/workspace-experiment.js";
import { workspaceFormerSlug } from "../schemas/workspace-former-slug.js";
import { InstantColumnSchema } from "./columns.js";
import {
  PERSONAL_WORKSPACE_METADATA,
  type WorkspaceCreation,
  type WorkspaceSeams,
} from "./workspace-seams.js";
import { formerSlugHeld } from "./workspace-slug-store.js";

/**
 * workspace-store.ts -- the workspaces an account is a member of, and the first one, made for it.
 *
 * A workspace is a Better Auth `organization` and its team the `member` rows,
 * read here through Drizzle over the plugin's own tables, since a desktop
 * caller holds an OAuth token and no session the plugin's endpoints would
 * take. A workspace is made through the plugin's server-only
 * `createOrganization` (`workspace-seams.ts`), so the organization and its
 * owner are the plugin's own rows. The account's first workspace is made the
 * first time it is asked for, under the account's name and a slug spelled
 * from it (`personalSlugsOf`), its metadata marked personal, and named the
 * account's in `personal_workspace`. That row, never the slug, is how a
 * start or a listing finds the account's default, and how every read
 * names the workspace for its owner as the owner is called now
 * (`WORKSPACE_NAME`) and lists it as personal, so it has no name of its own
 * and is never renamed; the mark is read only by a racing ensure, to know
 * its own, and it is otherwise a workspace like any other. That write is
 * no transaction: Better Auth writes over its own pool, outside the fiber's
 * `SqlClient`, so two Macs
 * ensuring at once settle on unique keys instead, the workspace's slug and
 * the account's row, and the one that loses adopts what the other made.
 * Whether an account is in a workspace is one condition, its `member` row,
 * which a statement elsewhere joins into its own where clause: a task is
 * read and written by every member of the workspace it names, so a store
 * gates a task through `taskReachableBy` and `reachableTask` rather than by
 * the account that started it.
 * A task or a coding agent reached on its owner's own GitHub token
 * (`github_access = 'token'`) is narrower: beside its owner, it is seen only
 * by a member whose own verified token GitHub last answered with its
 * repository, as the service wrote that answer in `github_repository_read`;
 * this module asks GitHub nothing.
 * A workspace's photo is the plugin's own `organization.logo`, kept as a
 * `data:` URL of one of `WORKSPACE_PHOTO_TYPE`; a list names only a digest of
 * it, and its bytes are read apart, by a member alone. The account's own
 * first workspace with no photo lists the account's sign-in picture, where
 * the renderer may draw it.
 * Every function is an effect over the ambient `Database`.
 */

/** How many hex characters of the account's id digest suffix its first workspace's slug where the readable one is taken. */
const PERSONAL_SUFFIX_CHARS = 8;

/** How many hex characters of a photo's digest name its version: enough that two photos of one workspace never share one. */
const PHOTO_VERSION_CHARS = 16;

/**
 * One workspace as its members see it: the account's role in it and the
 * GitHub accounts its connected installations are on, the first linked
 * first.
 */
export type Workspace = WireWorkspace;

/** What a workspace read answers: an effect over the ambient database. */
/**
 * A workspace's name as its members read it: an account's first workspace is
 * called by that account's name as it stands now, so a renamed account
 * renames it, and any other by its own. Note that the owner is read by the
 * workspace alone, never the account asking, because a teammate in someone's
 * first workspace reads it under the owner's name too; the workspace's own
 * name is what stands once the account is gone.
 */
export const WORKSPACE_NAME = sql<string>`coalesce((select "owner"."name" from ${personalWorkspace} as "personal" inner join ${user} as "owner" on "owner"."id" = "personal"."user_id" where "personal"."organization_id" = ${organization.id}), ${organization.name})`;

/**
 * The slugs a workspace stood under before its owner changed it, by name,
 * as one text with a space between each, empty for none: one value a live
 * row carries as it carries any other, and no slug holds a space.
 */
export const FORMER_SLUGS = sql<string>`coalesce((select string_agg("former"."slug", ' ' order by "former"."slug") from ${workspaceFormerSlug} as "former" where "former"."organization_id" = ${organization.id}), '')`;

export type WorkspaceStoreEffect<A, E = never> = Effect.Effect<
  A,
  StoreFailure | E,
  DatabaseServices
>;

const OrganizationIdSchema = Schema.Struct({ organizationId: Schema.String });

const WorkspaceRowSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  slug: Schema.String,
  /** The account's own id where this workspace is the first one made for it, else null. */
  personalOf: Schema.NullOr(Schema.String),
  /** Whether this workspace is the first one made for any account, the asking one or another. */
  personal: Schema.Boolean,
  /** The plugin's role text, which may list several roles comma-separated. */
  role: Schema.String,
  /** How many members the workspace has, the account among them. */
  memberCount: Schema.Number,
  /** The plugin's `logo` text, which holds the workspace's photo as a `data:` URL where it has one. */
  logo: Schema.NullOr(Schema.String),
  /** The account's own sign-in picture where this workspace is the first one made for it, else null. */
  ownerImage: Schema.NullOr(Schema.String),
  /** The slugs it stood under before, `FORMER_SLUGS` spells them. */
  formerSlugs: Schema.String,
});

const InstallationRowSchema = Schema.Struct({
  organizationId: Schema.String,
  installationId: Schema.Number,
  /** GitHub's numeric id of the account the installation is on, which outlives a rename of its login. */
  accountId: Schema.Number,
  /** The login of the GitHub account the installation is on. */
  login: Schema.String,
  /** The installation's status as its webhook, or a read of GitHub, last wrote it. */
  status: Schema.String,
});

type InstallationRow = typeof InstallationRowSchema.Type;

const ExperimentRowSchema = Schema.Struct({
  organizationId: Schema.String,
  experiment: Schema.String,
  on: Schema.Boolean,
  /** The account that changed it last, and its name now; null where that account is gone. */
  changedById: Schema.NullOr(Schema.String),
  changedByName: Schema.NullOr(Schema.String),
  changedAt: InstantColumnSchema,
});

type ExperimentRow = typeof ExperimentRowSchema.Type;

const findPersonalWorkspace = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: OrganizationIdSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ organizationId: personalWorkspace.organizationId })
        .from(personalWorkspace)
        .where(eq(personalWorkspace.userId, userId))
        .limit(1),
    ),
});

const findAccountFace = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ name: Schema.String, githubLogin: Schema.NullOr(Schema.String) }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ name: user.name, githubLogin: githubPersonalToken.githubLogin })
        .from(user)
        .leftJoin(githubPersonalToken, eq(githubPersonalToken.userId, user.id))
        .where(eq(user.id, userId)),
    ),
});

const findAccountNames = SqlSchema.findAll({
  Request: Schema.Array(Schema.String),
  Result: Schema.Struct({ id: Schema.String, name: Schema.String }),
  execute: (ids) =>
    Database.use((db) =>
      db
        .select({ id: user.id, name: user.name })
        .from(user)
        .where(inArray(user.id, [...ids])),
    ),
});

const findOrganizationBySlug = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: OrganizationIdSchema,
  execute: (slug) =>
    Database.use((db) =>
      db
        .select({ organizationId: organization.id })
        .from(organization)
        .where(eq(organization.slug, slug)),
    ),
});

const findOwnedPersonalOrganization = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  Result: OrganizationIdSchema,
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select({ organizationId: member.organizationId })
        .from(member)
        .innerJoin(organization, eq(organization.id, member.organizationId))
        .where(
          and(
            eq(member.userId, userId),
            eq(member.organizationId, organizationId),
            eq(member.role, WORKSPACE_ROLE.OWNER),
            eq(organization.metadata, JSON.stringify(PERSONAL_WORKSPACE_METADATA)),
            sql`not exists (select 1 from ${personalWorkspace} as "other" where "other"."organization_id" = ${organization.id} and "other"."user_id" <> ${userId})`,
          ),
        )
        .limit(1),
    ),
});

const insertPersonalWorkspace = SqlSchema.void({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.String,
    now: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(personalWorkspace)
        .values({ userId: row.userId, organizationId: row.organizationId, createdAt: row.now })
        .onConflictDoNothing(),
    ),
});

/**
 * The condition that a membership's role, the plugin's text, which may name
 * several roles comma-separated as `roleOf` reads it, is one that manages the
 * workspace (`MANAGING_ROLES`): read on `member.role` wherever a statement
 * reads `member`.
 */
export function managingRole(): SQL {
  return sql`string_to_array(replace(${member.role}, ' ', ''), ',') && array[${sql.join(
    MANAGING_ROLES.map((role) => sql`${role}`),
    sql`, `,
  )}]::text[]`;
}

/**
 * The condition that the account is a member of the workspace: each a literal
 * id, or the column of a row the statement reads, such as a task's own
 * `organization_id`, so a statement gates on membership in its own where clause.
 */
function memberOfWorkspace(userId: string | SQLWrapper, organizationId: string | SQLWrapper): SQL {
  return exists(
    queryBuilder
      .select({ one: member.id })
      .from(member)
      .where(and(eq(member.userId, userId), eq(member.organizationId, organizationId))),
  );
}

const findMemberWorkspace = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select({ id: organization.id })
        .from(organization)
        .where(
          and(eq(organization.id, organizationId), memberOfWorkspace(userId, organization.id)),
        ),
    ),
});

const otherMember = alias(member, "other_member");

const updateSoleMemberToOwner = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .update(member)
        .set({ role: WORKSPACE_ROLE.OWNER })
        .where(
          and(
            eq(member.userId, userId),
            eq(member.organizationId, organizationId),
            notExists(
              queryBuilder
                .select({ one: otherMember.id })
                .from(otherMember)
                .where(
                  and(
                    eq(otherMember.organizationId, organizationId),
                    ne(otherMember.userId, userId),
                  ),
                ),
            ),
          ),
        ),
    ),
});

const findMemberWorkspaceIds = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ organizationId: member.organizationId })
        .from(member)
        .where(eq(member.userId, userId)),
    ),
});

/**
 * The workspaces of the account holding a task it reaches, on the task
 * list's own rule of who reads a task (`taskReachableBy`), each at its
 * first such task, so a workspace of thousands is read no further.
 */
const findWorkspacesWithTasks = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ organizationId: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ organizationId: member.organizationId })
        .from(member)
        .where(
          and(
            eq(member.userId, userId),
            exists(
              db
                .select({ one: task.id })
                .from(task)
                .where(
                  and(eq(task.organizationId, member.organizationId), taskReachableBy(userId)),
                ),
            ),
          ),
        ),
    ),
});

const WorkspaceAgentConversationSchema = Schema.Struct({
  agentId: Schema.String,
  userId: Schema.String,
  conversationId: Schema.String,
  sessionId: Schema.NullOr(Schema.String),
  repository: Schema.NullOr(Schema.String),
  deviceId: Schema.NullOr(Schema.String),
});

const findWorkspaceAgentConversations = SqlSchema.findAll({
  Request: Schema.String,
  Result: WorkspaceAgentConversationSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({
          agentId: agentTable.id,
          userId: agentTable.userId,
          conversationId: agentTable.conversationId,
          sessionId: conversations.runtimeSessionId,
          repository: agentTable.repository,
          deviceId: sql<
            string | null
          >`case when ${agentTable.machine} = ${AGENT_MACHINE.DEVICE} then ${agentTable.deviceId} end`,
        })
        .from(agentTable)
        .leftJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .where(eq(agentTable.organizationId, organizationId)),
    ),
});

const findWorkspaceLogo = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  Result: Schema.Struct({ logo: Schema.NullOr(Schema.String) }),
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select({ logo: organization.logo })
        .from(organization)
        .where(
          and(eq(organization.id, organizationId), memberOfWorkspace(userId, organization.id)),
        ),
    ),
});

const WorkspaceFaceSchema = Schema.Struct({ name: Schema.String, createdAt: Schema.Date });

const findWorkspaceFace = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: WorkspaceFaceSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ name: WORKSPACE_NAME, createdAt: organization.createdAt })
        .from(organization)
        .where(eq(organization.id, organizationId))
        .limit(1),
    ),
});

/** The workspaces the account is a member of, or the one named among them, as rows, each with how many members it has, counted apart from the account's own row the read joins. */
function workspaceRows(db: DatabaseClient, userId: string, organizationId?: string) {
  return db
    .select({
      id: organization.id,
      name: WORKSPACE_NAME,
      slug: organization.slug,
      personalOf: personalWorkspace.userId,
      personal: sql<boolean>`exists(select 1 from ${personalWorkspace} as "first" where "first"."organization_id" = ${organization.id})`,
      role: member.role,
      memberCount: sql<number>`(select count(*)::int from ${member} as "members" where "members"."organization_id" = ${organization.id})`,
      logo: organization.logo,
      ownerImage: user.image,
      formerSlugs: FORMER_SLUGS,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .leftJoin(
      personalWorkspace,
      and(
        eq(personalWorkspace.organizationId, organization.id),
        eq(personalWorkspace.userId, userId),
      ),
    )
    .leftJoin(user, eq(user.id, personalWorkspace.userId))
    .where(
      and(
        eq(member.userId, userId),
        organizationId === undefined ? undefined : eq(organization.id, organizationId),
      ),
    )
    .orderBy(asc(WORKSPACE_NAME), asc(organization.id));
}

/**
 * The installations connected to the workspaces the account is a member of,
 * or to the one named among them, each workspace's first linked first. A
 * read of its own rather than a join on the workspaces', because a
 * workspace holding several would otherwise be listed once for each.
 */
function installationRows(db: DatabaseClient, userId: string, organizationId?: string) {
  return db
    .select({
      organizationId: githubInstallation.organizationId,
      installationId: githubInstallation.installationId,
      accountId: githubInstallation.accountId,
      login: githubInstallation.accountLogin,
      status: githubInstallation.status,
    })
    .from(githubInstallation)
    .innerJoin(member, eq(member.organizationId, githubInstallation.organizationId))
    .where(
      and(
        eq(member.userId, userId),
        organizationId === undefined
          ? undefined
          : eq(githubInstallation.organizationId, organizationId),
      ),
    )
    .orderBy(asc(githubInstallation.createdAt), asc(githubInstallation.installationId));
}

const findAllInstallations = SqlSchema.findAll({
  Request: Schema.String,
  Result: InstallationRowSchema,
  execute: (userId) => Database.use((db) => installationRows(db, userId)),
});

const findInstallations = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  Result: InstallationRowSchema,
  execute: ({ userId, organizationId }) =>
    Database.use((db) => installationRows(db, userId, organizationId)),
});

/**
 * The experiments chosen for the workspaces the account is a member of, or
 * for the one named among them, each with who changed it last under the
 * name the service holds now. A read of its own, as the installations are,
 * since a workspace holds one row per experiment.
 */
function experimentRows(db: DatabaseClient, userId: string, organizationId?: string) {
  return db
    .select({
      organizationId: workspaceExperiment.organizationId,
      experiment: workspaceExperiment.experiment,
      on: workspaceExperiment.on,
      changedById: workspaceExperiment.changedBy,
      changedByName: user.name,
      changedAt: workspaceExperiment.changedAt,
    })
    .from(workspaceExperiment)
    .innerJoin(member, eq(member.organizationId, workspaceExperiment.organizationId))
    .leftJoin(user, eq(user.id, workspaceExperiment.changedBy))
    .where(
      and(
        eq(member.userId, userId),
        organizationId === undefined
          ? undefined
          : eq(workspaceExperiment.organizationId, organizationId),
      ),
    )
    .orderBy(asc(workspaceExperiment.experiment));
}

const findAllExperiments = SqlSchema.findAll({
  Request: Schema.String,
  Result: ExperimentRowSchema,
  execute: (userId) => Database.use((db) => experimentRows(db, userId)),
});

const findExperiments = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  Result: ExperimentRowSchema,
  execute: ({ userId, organizationId }) =>
    Database.use((db) => experimentRows(db, userId, organizationId)),
});

/** Rows by the workspace they stand for, each list in the order read. */
function byWorkspace<Row extends { readonly organizationId: string }>(
  rows: readonly Row[],
): ReadonlyMap<string, readonly Row[]> {
  const grouped = new Map<string, Row[]>();

  for (const row of rows) {
    const listed = grouped.get(row.organizationId);

    if (listed === undefined) grouped.set(row.organizationId, [row]);
    else listed.push(row);
  }

  return grouped;
}

/** An experiment row as the wire carries it, naming its changer only while their account stands. */
function experimentOfRow(row: ExperimentRow): NonNullable<Workspace["experiments"]>[number] {
  return {
    experiment: row.experiment,
    on: row.on,
    changedBy:
      row.changedById === null || row.changedByName === null
        ? null
        : { id: row.changedById, name: row.changedByName },
    changedAt: row.changedAt.getTime(),
  };
}

const findWorkspaces = SqlSchema.findAll({
  Request: Schema.String,
  Result: WorkspaceRowSchema,
  execute: (userId) => Database.use((db) => workspaceRows(db, userId)),
});

const findWorkspace = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  Result: WorkspaceRowSchema,
  execute: ({ userId, organizationId }) =>
    Database.use((db) => workspaceRows(db, userId, organizationId)),
});

/** The photo a workspace's `logo` holds, where it is a `data:` URL of a photo's type whose bytes read; nothing for any other text. */
function photoOfLogo(logo: string | null): WorkspacePhoto | undefined {
  return logo === null ? undefined : workspacePhotoOfDataUrl(logo);
}

/**
 * What a row shows of the workspace's face: a digest of its photo where it
 * holds one, else, on the account's own first workspace, the account's
 * sign-in picture where the renderer may draw it, else nothing.
 */
function faceOfRow(
  row: typeof WorkspaceRowSchema.Type,
): Pick<Workspace, "photoVersion" | "pictureUrl"> {
  if (row.logo !== null && photoOfLogo(row.logo) !== undefined) {
    const digest = createHash("sha256").update(row.logo).digest("hex");

    return { photoVersion: digest.slice(0, PHOTO_VERSION_CHARS) };
  }

  const pictureUrl = row.personalOf === null ? undefined : pinnedPictureUrl(row.ownerImage);

  return pictureUrl === undefined ? {} : { pictureUrl };
}

/**
 * One row as the wire carries the workspace, with its installations: every
 * one, and again the first linked that is still active, else the first
 * linked, as the one a desktop from before several reads.
 */
function workspaceOfRow(
  row: typeof WorkspaceRowSchema.Type,
  installations: readonly InstallationRow[],
  experiments: readonly ExperimentRow[],
): Workspace {
  const githubInstallations = installations.map((installation) => ({
    installationId: installation.installationId,
    login: installation.login,
    active: installation.status === GITHUB_INSTALLATION_STATUS.ACTIVE,
  }));

  // Note that a desktop from before several reads one account alone, so it reads the first one
  // still active, because the first linked may have lapsed while another runs.
  const first = githubInstallations.find((one) => one.active) ?? githubInstallations[0];

  const workspace: Workspace = {
    id: row.id,
    name: row.name,
    slug: row.slug,
    role: roleOf(row.role),
    github: first === undefined ? null : { login: first.login, active: first.active },
    githubInstallations,
    memberCount: row.memberCount,
    ...faceOfRow(row),
    ...formerSlugsOf(row.formerSlugs),
    ...(experiments.length === 0 ? undefined : { experiments: experiments.map(experimentOfRow) }),
  };

  return row.personal ? { ...workspace, personal: true } : workspace;
}

/**
 * A slug spelled from a name: lowercase letters and digits, a hyphen between
 * runs of them, and never one an account's first workspace falls back to or
 * one our own pages stand under; empty where the name has no letter or digit.
 */
function spelledSlugOf(name: string): string {
  const spelled = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, WORKSPACE_BOUNDS.MAX_SLUG_CHARS)
    .replace(/-+$/u, "");

  if (spelled === "") return "";

  // Note that no name takes the slug an account's first workspace falls back to, so an ensure finds its own there, nor a step of our own paths.
  const own =
    spelled.startsWith(PERSONAL_WORKSPACE_SLUG_PREFIX) || RESERVED_WORKSPACE_SLUGS.has(spelled);

  return own ? `workspace-${spelled}` : spelled;
}

/** A workspace's slug spelled from its name, "workspace" where the name has none. */
function slugOf(name: string): string {
  return spelledSlugOf(name) || "workspace";
}

/** Whether an organization already stands for what a workspace is being made for, as the caller reads it. */
type OrganizationLinked = (organizationId: string) => WorkspaceStoreEffect<boolean>;

/**
 * The slugs an account's first workspace is tried under, in order: spelled
 * from the account's name, else its GitHub login, then that with a suffix
 * of the account's own, then `personal-<id>`, and last that with a suffix
 * nobody can know beforehand. Note that every slug but the last is the
 * same for every ensure of the account, so two racing ensures meet on one
 * and the loser adopts the winner's, rather than each making its own.
 */
function personalSlugsOf(
  userId: string,
  name: string,
  githubLogin: string | null,
): readonly [string, ...string[]] {
  const fallback = `${PERSONAL_WORKSPACE_SLUG_PREFIX}${userId}`;
  const last = `${fallback}-${randomUUID()}`;
  const readable = spelledSlugOf(name) || spelledSlugOf(githubLogin ?? "");

  if (readable === "") return [fallback, last];
  const suffix = createHash("sha256").update(userId).digest("hex").slice(0, PERSONAL_SUFFIX_CHARS);

  return [readable, `${readable}-${suffix}`, fallback, last];
}

/**
 * A workspace made under the first of the slugs the plugin takes, with the
 * account as its owner. A slug the plugin refuses as taken is adopted only
 * where the organization under it is already linked to what the workspace
 * stands for, which is a racing call having made it first; an organization
 * anyone else made under the slug is never adopted, and the next slug is
 * tried. Nothing under the slug means the plugin refused for another
 * reason, and that refusal, or the last slug's, is answered as it was. A
 * slug some workspace stood under before is passed over, but for the last.
 */
function createLinkedOrganization(
  creation: Omit<WorkspaceCreation, "slug">,
  slugs: readonly [string, ...string[]],
  linked: OrganizationLinked,
  seams: WorkspaceSeams,
): WorkspaceStoreEffect<string, Cause.UnknownError> {
  const [slug, ...rest] = slugs;
  const [next, ...after] = rest;

  // Note that a slug some workspace stood under before stays that workspace's, so none is made under it while another is left to try.
  if (next !== undefined) {
    return Effect.flatMap(formerSlugHeld(slug), (held) =>
      held
        ? createLinkedOrganization(creation, [next, ...after], linked, seams)
        : madeOrAdopted(creation, slug, [next, ...after], linked, seams),
    );
  }

  return madeOrAdopted(creation, slug, [], linked, seams);
}

/** The workspace made under the slug, or adopted where a racing call made it first, else the next slug tried, as `createLinkedOrganization` says. */
function madeOrAdopted(
  creation: Omit<WorkspaceCreation, "slug">,
  slug: string,
  rest: readonly string[],
  linked: OrganizationLinked,
  seams: WorkspaceSeams,
): WorkspaceStoreEffect<string, Cause.UnknownError> {
  return seams.createOrganization({ ...creation, slug }).pipe(
    Effect.map((created) => created.id),
    Effect.catch((refusal) =>
      Effect.flatMap(findOrganizationBySlug(slug), (standing) => {
        if (Option.isNone(standing)) return Effect.fail(refusal);
        const { organizationId } = standing.value;

        return Effect.flatMap(linked(organizationId), (adopted) => {
          if (adopted) return Effect.succeed(organizationId);
          const [next, ...after] = rest;

          if (next === undefined) return Effect.fail(refusal);

          return createLinkedOrganization(creation, [next, ...after], linked, seams);
        });
      }),
    ),
  );
}

/**
 * Whether the organization under one of the account's first workspace's
 * slugs is its own: the account is its owner member and its metadata marks
 * it personal, which a racing ensure makes it before it writes the row
 * naming it the account's, and no row names it another account's. Note
 * that the mark is asked as well as the owner, because a readable slug is
 * one a workspace the account made itself may stand under, which is never
 * its first.
 */
function isOwnPersonalOrganization(
  userId: string,
  organizationId: string,
): WorkspaceStoreEffect<boolean> {
  return Effect.map(findOwnedPersonalOrganization({ userId, organizationId }), Option.isSome);
}

/** The condition that the account is a member of the workspace a statement names, each by its id or a column standing for it. */
export function workspaceReachableBy(
  userId: string | SQLWrapper,
  organizationId: string | SQLWrapper,
): SQL {
  return memberOfWorkspace(userId, organizationId);
}

/** How a task or an agent row was reached on GitHub, whose it is, and its repository, as `seenThroughGitHub` reads them. */
interface GitHubReachedColumns {
  readonly access: SQLWrapper;
  readonly owner: SQLWrapper;
  readonly repository: SQLWrapper;
}

/**
 * The condition that the account sees a row as the way it reached GitHub
 * allows: one reached through the workspace's App by every member, and one
 * reached on its owner's own token by that owner and by any other member
 * whose own token stands verified and was last answered with the row's
 * repository.
 */
function seenThroughGitHub(userId: string, row: GitHubReachedColumns): SQL {
  const readsRepository = exists(
    queryBuilder
      .select({ one: githubRepositoryRead.userId })
      .from(githubRepositoryRead)
      .innerJoin(githubPersonalToken, eq(githubPersonalToken.userId, githubRepositoryRead.userId))
      .where(
        and(
          eq(githubRepositoryRead.userId, userId),
          eq(githubRepositoryRead.repository, sql`lower(${row.repository})`),
          eq(githubRepositoryRead.readable, true),
          eq(githubPersonalToken.status, GITHUB_TOKEN_STATUS.VERIFIED),
        ),
      ),
  );

  return sql`(${eq(row.access, GITHUB_ACCESS.APP)} or ${eq(row.owner, userId)} or ${readsRepository})`;
}

/** The columns of an agent row its reach is read from: `agentTable`'s own, or an alias's. */
interface AgentReachColumns {
  readonly githubAccess: SQLWrapper;
  readonly userId: SQLWrapper;
  readonly repository: SQLWrapper;
  readonly organizationId: SQLWrapper;
  readonly managerRole: SQLWrapper;
  readonly servesUserId: SQLWrapper;
}

/** The condition that the account sees the coding agent row as its GitHub access allows (`seenThroughGitHub`); `agent` names an alias's row in `agentTable`'s place. */
function agentSeenThroughGitHubBy(userId: string, agent: AgentReachColumns = agentTable): SQL {
  return seenThroughGitHub(userId, {
    access: agent.githubAccess,
    owner: agent.userId,
    repository: agent.repository,
  });
}

/**
 * The condition that the agent row a statement reads is no member's Chief
 * of Staff (`MANAGER_ROLE`), or the one that serves the account: a Chief of
 * Staff is its member's own, so every read of agents keeps it from everyone
 * else, as if it did not stand. Note that it reads the row's own columns
 * alone, so it filters the rows a statement's indexes already found and
 * changes no plan.
 */
function chiefOfStaffReadableBy(userId: string, agent: AgentReachColumns = agentTable): SQL {
  return sql`(${agent.managerRole} is distinct from ${MANAGER_ROLE.CHIEF_OF_STAFF} or ${agent.servesUserId} = ${userId})`;
}

/**
 * The condition that the agent row a statement reads is the Chief of Staff
 * of a member other than the account: what `chiefOfStaffReadableBy` keeps
 * from it, and so a row it never held, which a live read's delta never
 * names to it, even as gone.
 */
export function chiefOfStaffOfAnother(userId: string): SQL {
  return sql`(${agentTable.managerRole} = ${MANAGER_ROLE.CHIEF_OF_STAFF} and ${agentTable.servesUserId} is distinct from ${userId})`;
}

/**
 * The condition that the account sees the coding agent row: as its GitHub
 * access allows (`seenThroughGitHub`), and, for a member's Chief of Staff,
 * only as the member it serves (`chiefOfStaffReadableBy`); for a statement
 * that gates its workspace already; `agent` names an alias's row in
 * `agentTable`'s place.
 */
export function agentSeenBy(userId: string, agent: AgentReachColumns = agentTable): SQL {
  return sql`(${agentSeenThroughGitHubBy(userId, agent)} and ${chiefOfStaffReadableBy(userId, agent)})`;
}

/**
 * The condition that the account reaches the coding agent row itself: it is
 * a member of the agent's workspace, and sees it (`agentSeenBy`): as its
 * GitHub access allows, and a Chief of Staff only as its member. It gates
 * what an agent does as itself, under the member who started it: its own
 * writes and reads by its id or its conversation, and its posts. What a
 * member, or another agent, reads or does to an agent keeps `agentVisibleTo`.
 */
export function agentReachableBy(userId: string, agent: AgentReachColumns = agentTable): SQL {
  return sql`(${memberOfWorkspace(userId, agent.organizationId)} and ${agentSeenBy(userId, agent)})`;
}

/**
 * The condition that the account may read and write the coding agent row a
 * statement reads, the one rule a member, or another agent, keeps for every
 * list of agents and every read or write by id: it reaches the agent
 * (`agentReachableBy`), and its task too (`taskReachableBy`), where it
 * stands on one; an agent on no task is decided by its workspace's
 * membership alone. Note that the task is asked as well, because a read
 * of an agent by its id would otherwise skip the GitHub visibility of its
 * task, which a list of the task's agents keeps. An agent acting as itself
 * keeps `agentReachableBy` alone, so its starter losing the task's
 * visibility never leaves a working agent mute.
 */
export function agentVisibleTo(userId: string): SQL {
  return sql`(${agentReachableBy(userId)} and ${agentTaskReachedBy(userId)})`;
}

/**
 * The condition that the account may hand the coding agent row a statement
 * reads another agent's message (`message_agent`): it may read it
 * (`agentVisibleTo`), or it is another member's Chief of Staff the account
 * would see but for whose it is. Note that a Chief of Staff takes messages
 * from every agent of its workspace while none but its member reads it, so
 * its id, which its own messages name, is all a sender holds of it.
 */
export function agentMessageableBy(userId: string): SQL {
  return sql`(${memberOfWorkspace(userId, agentTable.organizationId)} and ${agentSeenThroughGitHubBy(userId)} and ${agentTaskReachedBy(userId)})`;
}

/** The condition that the coding agent row stands on no task, or on one the account reaches (`taskReachableBy`). */
function agentTaskReachedBy(userId: string): SQL {
  const taskReached = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, agentTable.taskId), taskReachableBy(userId))),
  );

  return sql`(${isNull(agentTable.taskId)} or ${taskReached})`;
}

/** The condition that the account sees the task row as its GitHub access allows (`seenThroughGitHub`), for a statement that gates its workspace already. */
function taskSeenBy(userId: string): SQL {
  return seenThroughGitHub(userId, {
    access: task.githubAccess,
    owner: task.userId,
    repository: task.repository,
  });
}

/** The condition that the account reaches the task row, its membership of the task's workspace stated by `membership`: asked (`taskReachableBy`) or joined (`taskReachedByJoin`). */
function taskReachedThrough(userId: string, membership: SQL): SQL {
  return sql`(${membership} and ${taskSeenBy(userId)})`;
}

/** The condition that the account may read and write the task row a statement reads: it is a member of the task's workspace, and sees it as its GitHub access allows. */
export function taskReachableBy(userId: string): SQL {
  return taskReachedThrough(userId, memberOfWorkspace(userId, task.organizationId));
}

/**
 * The condition a statement that reads the task row joins `member` on, so
 * it reads only a task the account reaches (`taskReachableBy`): the joined
 * row is the account's membership of the task's workspace, and the rest of
 * the rule is asked beside it. Note that the live reads join membership
 * rather than ask it, so each keeps this one condition rather than its own.
 */
export function taskReachedByJoin(userId: string): SQL {
  const membership = sql`(${eq(member.organizationId, task.organizationId)} and ${eq(member.userId, userId)})`;

  return taskReachedThrough(userId, membership);
}

/**
 * The page version's workspace: its own, or, for a row an older service
 * wrote before the column, its task's. Note that the fallback goes once
 * `workspace_id` is NOT NULL.
 */
function pageWorkspaceOf(): SQL {
  const taskWorkspace = queryBuilder
    .select({ organizationId: task.organizationId })
    .from(task)
    .where(eq(task.id, taskPageVersion.taskId));

  return sql`coalesce(${taskPageVersion.workspaceId}, (${taskWorkspace}))`;
}

/**
 * The page's origin clause: where it was shown on a task that still stands,
 * the task's own rule (`taskReachableBy`); otherwise nothing more. Note that
 * reading pages by workspace membership alone is this clause dropped.
 */
function pageOriginReachedBy(userId: string): SQL {
  const taskReached = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, taskPageVersion.taskId), taskReachableBy(userId))),
  );

  return sql`(${isNull(taskPageVersion.taskId)} or ${taskReached})`;
}

/**
 * The condition that the account may read and write the page version row a
 * statement reads, the one rule every page read and write keeps: it is a
 * member of the page's workspace, and reaches its origin.
 */
export function pageReadableBy(userId: string): SQL {
  return sql`(${memberOfWorkspace(userId, pageWorkspaceOf())} and ${pageOriginReachedBy(userId)})`;
}

/** The task under this id, where the account is a member of its workspace; any other id reads as no task. */
export function reachableTask(userId: string, taskId: string): SQL | undefined {
  return and(eq(task.id, taskId), taskReachableBy(userId));
}

/** The account's first workspace, by id; nothing before it was ever ensured. */
export function personalWorkspaceOf(userId: string): WorkspaceStoreEffect<Option.Option<string>> {
  return Effect.map(
    findPersonalWorkspace(userId),
    Option.map((row) => row.organizationId),
  );
}

/**
 * The account's first workspace, made the first time it is asked for:
 * the plugin creates the organization with the account as its owner, and
 * the row naming it the account's is written once, so the second ensure
 * makes nothing. The row is read back rather than taken from the insert,
 * because where two ensures race the row that stands may be the other's.
 * Nothing for an account gone.
 */
export function ensurePersonalWorkspace(
  userId: string,
  seams: WorkspaceSeams,
): WorkspaceStoreEffect<Option.Option<string>, Cause.UnknownError> {
  return Effect.gen(function* () {
    const standing = yield* personalWorkspaceOf(userId);

    if (Option.isSome(standing)) return standing;
    const account = yield* findAccountFace(userId);

    if (Option.isNone(account)) return Option.none();
    const { name, githubLogin } = account.value;

    const organizationId = yield* createLinkedOrganization(
      { name, userId, metadata: PERSONAL_WORKSPACE_METADATA },
      personalSlugsOf(userId, name, githubLogin),
      (candidate) => isOwnPersonalOrganization(userId, candidate),
      seams,
    );

    const now = yield* DateTime.nowAsDate;
    yield* insertPersonalWorkspace({ userId, organizationId, now });

    return yield* personalWorkspaceOf(userId);
  });
}

/** Whether the account is a member of the workspace; a workspace that names nothing has none. */
export function isWorkspaceMember(
  userId: string,
  organizationId: string,
): WorkspaceStoreEffect<boolean> {
  return Effect.map(findMemberWorkspace({ userId, organizationId }), Option.isSome);
}

/**
 * Makes the account the owner of a workspace it is the only member of, so
 * its account's deletion may delete the workspace through the plugin, which
 * lets an owner alone delete one; a workspace anyone else is in is left as
 * it is, in the same statement.
 */
export function claimSoleWorkspace(
  userId: string,
  organizationId: string,
): WorkspaceStoreEffect<void> {
  return updateSoleMemberToOwner({ userId, organizationId });
}

/** The ids of every workspace the account is a member of, in no order. */
export function memberWorkspaceIds(userId: string): WorkspaceStoreEffect<readonly string[]> {
  return Effect.map(findMemberWorkspaceIds(userId), (rows) =>
    rows.map((row) => row.organizationId),
  );
}

/** The ids of the workspaces in which the account reaches any task, in no order: whether it has ever had a task there, whatever list a window holds. */
export function workspacesWithTasks(userId: string): WorkspaceStoreEffect<readonly string[]> {
  return Effect.map(findWorkspacesWithTasks(userId), (rows) =>
    rows.map((row) => row.organizationId),
  );
}

/** An agent's conversation as a workspace's delete reads it: its id, the runtime session it last ran, where it ran one, the repository the agent started in, where it has one, and the agent, its starter, and the device it was pinned to, where it is a local agent pinned to one. */
export type WorkspaceAgentConversation = typeof WorkspaceAgentConversationSchema.Type;

/**
 * The conversation of every agent of the workspace, whoever ran it, with
 * the session it runs in and its repository. A conversation names the
 * account that ran it rather than the workspace, so a workspace's delete
 * reads these while its agents stand and, once they are gone, deletes the
 * conversations, as a task's delete does its own, the sessions' sandboxes,
 * the workspace's drive, and the local agents' folders on their
 * devices.
 */
export function workspaceAgentConversations(
  organizationId: string,
): WorkspaceStoreEffect<readonly WorkspaceAgentConversation[]> {
  return findWorkspaceAgentConversations(organizationId);
}

/**
 * Every workspace the account is a member of, its first one first and the
 * rest by name, each once however many installations it holds. An
 * installation suspended or removed is listed inactive rather than left
 * out, so its workspace's tasks stay reachable; GitHub refuses its
 * repository work on its own.
 */
export function listWorkspaces(userId: string): WorkspaceStoreEffect<readonly Workspace[]> {
  return Effect.gen(function* () {
    const rows = yield* findWorkspaces(userId);
    const installations = byWorkspace(yield* findAllInstallations(userId));
    const experiments = byWorkspace(yield* findAllExperiments(userId));

    return [
      ...rows.filter((row) => row.personalOf !== null),
      ...rows.filter((row) => row.personalOf === null),
    ].map((row) =>
      workspaceOfRow(row, installations.get(row.id) ?? [], experiments.get(row.id) ?? []),
    );
  });
}

/**
 * A logo's text as its bytes, the ones the held read digests. Note that it
 * is `decode(…, 'escape')` over the text with each backslash doubled, rather
 * than `convert_to`, because Realtime refuses any function Postgres does not
 * mark immutable, and `convert_to` and `textsend` are only stable.
 */
const LOGO_BYTES = sql`decode(replace(${organization.logo}, ${"\\"}, ${"\\\\"}), 'escape')`;

/** The base64 a logo's `data:` URL carries, after its comma. */
const LOGO_PAYLOAD = sql`substring(${organization.logo} from position(',' in ${organization.logo}) + 1)`;

/** The first bytes of a logo's photo, which name its image type (`sniffImageType`). */
const LOGO_HEAD = sql`decode(left(${LOGO_PAYLOAD}, 16), 'base64')`;

/**
 * A logo that holds a photo, as the held read reads one
 * (`workspacePhotoOfDataUrl`): a `data:` URL of one of
 * `WORKSPACE_PHOTO_TYPE` whose base64 reads whole, and whose bytes are the
 * image its label names. Note that the base64 is only decoded once it is
 * known to read, inside the outer case, so a logo of any other text answers
 * false rather than failing the statement.
 */
const LOGO_IS_PHOTO = sql<boolean>`case when coalesce(${organization.logo} ~ ${`^data:(${Object.values(WORKSPACE_PHOTO_TYPE).join("|")});base64,[A-Za-z0-9+/]+={0,2}$`}, false) and length(${LOGO_PAYLOAD}) % 4 = 0 then case split_part(substring(${organization.logo} from 6), ';', 1)
  when ${WORKSPACE_PHOTO_TYPE.PNG} then substring(${LOGO_HEAD} from 1 for 8) = '\\x89504e470d0a1a0a'::bytea
  when ${WORKSPACE_PHOTO_TYPE.JPEG} then substring(${LOGO_HEAD} from 1 for 3) = '\\xffd8ff'::bytea
  when ${WORKSPACE_PHOTO_TYPE.WEBP} then substring(${LOGO_HEAD} from 1 for 4) = '\\x52494646'::bytea and substring(${LOGO_HEAD} from 9 for 4) = '\\x57454250'::bytea
  else false end else false end`;

/**
 * A workspace's photo's version as a held read selects it: the first
 * characters of its bytes' digest where its logo holds a photo, else null,
 * so a row carries no photo's bytes. Note that a photo is told by its
 * `data:` label alone, where the held read also reads its bytes, because a
 * photo is checked when it is set.
 */
export const LIVE_PHOTO_VERSION = sql<
  string | null
>`case when ${LOGO_IS_PHOTO} then left(encode(sha256(${LOGO_BYTES}), 'hex'), ${PHOTO_VERSION_CHARS}) end`;

/** One workspace the account is a member of, as its list carries it; nothing for one it is not in. */
export function workspaceOf(
  userId: string,
  organizationId: string,
): WorkspaceStoreEffect<Option.Option<Workspace>> {
  return Effect.gen(function* () {
    const row = yield* findWorkspace({ userId, organizationId });

    if (Option.isNone(row)) return Option.none();
    const installations = yield* findInstallations({ userId, organizationId });
    const experiments = yield* findExperiments({ userId, organizationId });

    return Option.some(workspaceOfRow(row.value, installations, experiments));
  });
}

/**
 * The GitHub account a workspace is seen as, by GitHub's numeric id, to a
 * member of it alone: the first linked installation still active, else the
 * first linked, as the list's `github` names it; nothing for a workspace it
 * is not in, or one with no installation.
 */
export function workspaceGitHubAccountId(
  userId: string,
  organizationId: string,
): WorkspaceStoreEffect<Option.Option<number>> {
  return Effect.map(findInstallations({ userId, organizationId }), (installations) => {
    const active = installations.find((one) => one.status === GITHUB_INSTALLATION_STATUS.ACTIVE);

    return Option.fromNullishOr((active ?? installations[0])?.accountId);
  });
}

/** One workspace's photo as its bytes, to a member of it alone; nothing for a workspace it is not in, or one that holds no photo. */
export function readWorkspacePhoto(
  userId: string,
  organizationId: string,
): WorkspaceStoreEffect<Option.Option<WorkspacePhoto>> {
  return Effect.map(findWorkspaceLogo({ userId, organizationId }), (found) =>
    Option.flatMap(found, (row) => Option.fromNullishOr(photoOfLogo(row.logo))),
  );
}

/** A workspace's name, as its members read it, and when it was made. */
export type WorkspaceFace = typeof WorkspaceFaceSchema.Type;

/**
 * One workspace's name and creation, by its id alone, for the service's own
 * analytics to name the workspace a count is grouped under; nothing for an
 * id no workspace holds. No account gates it, because no member asks for it.
 */
export function readWorkspaceFace(
  organizationId: string,
): WorkspaceStoreEffect<Option.Option<WorkspaceFace>> {
  return findWorkspaceFace(organizationId);
}

/**
 * A workspace created with the name given, the account its owner, through
 * the plugin's server-only create; its slug is spelled from the name, and a
 * slug the plugin refuses as taken is never adopted: the workspace takes the
 * same slug with a suffix nobody can know beforehand.
 */
export function createWorkspace(
  userId: string,
  name: string,
  seams: WorkspaceSeams,
): WorkspaceStoreEffect<string, Cause.UnknownError> {
  const slug = slugOf(name);

  return createLinkedOrganization(
    { name, userId, metadata: {} },
    [slug, `${slug}-${randomUUID().slice(0, 8)}`],
    () => Effect.succeed(false),
    seams,
  );
}

/**
 * The name each account named holds now, by its id, for the window to say
 * who did a piece of work: a member who has since left a workspace is still
 * named, and an account that is gone is left out.
 */
export function readAccountNames(
  ids: readonly string[],
): WorkspaceStoreEffect<ReadonlyMap<string, string>> {
  const asked = [...new Set(ids)];

  if (asked.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findAccountNames(asked),
    (rows) => new Map(rows.map((row) => [row.id, row.name])),
  );
}
