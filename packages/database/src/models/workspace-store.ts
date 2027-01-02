import { createHash, randomUUID } from "node:crypto";
import { pinnedPictureUrl, soleGitHubAccountAvatarUrl } from "@repo/features/account-picture";
import { AGENT_KIND, AGENT_MACHINE, MANAGER_ROLE } from "@repo/features/agent-wire";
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
  isNotNull,
  isNull,
  isSQLWrapper,
  ne,
  not,
  notExists,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { type Cause, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { livePageKeysIn } from "../core/live-statement.js";
import {
  Database,
  type DatabaseClient,
  type DatabaseServices,
  queryBuilder,
  type StoreFailure,
  violatesUnique,
} from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase, ScopedDatabase, WorkspaceDatabase } from "../core/scoped-db.js";
import { GithubApprovalRequestSchema } from "../github-approval-request-json.js";
import { GITHUB_INSTALLATION_STATUS } from "../github-installation-vocabulary.js";
import { agentTable } from "../schemas/agent.js";
import { invitation, member, organization, user } from "../schemas/auth.js";
import { githubInstallation } from "../schemas/github-installation.js";
import { githubPersonalToken } from "../schemas/github-personal-token.js";
import { githubRepositoryRead } from "../schemas/github-repository-read.js";
import { inboxItem } from "../schemas/inbox.js";
import { managerEveryone } from "../schemas/manager-everyone.js";
import { managerMember } from "../schemas/manager-member.js";
import { conversations } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { workspaceFormerSlug } from "../schemas/workspace-former-slug.js";
import { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import { INVITATION_STATUS } from "../storage-vocabulary.js";
import { PRIMARY_REPOSITORY, primaryRepositoryOf } from "./primary-repository.js";
import { SERVED_EXPERIMENT_ROWS } from "./workspace-experiment-store.js";
import {
  PERSONAL_WORKSPACE_METADATA,
  type WorkspaceCreation,
  type WorkspaceSeams,
} from "./workspace-seams.js";
import { formerSlugHeld } from "./workspace-slug-store.js";

const PERSONAL_SUFFIX_CHARS = 8;

const PHOTO_VERSION_CHARS = 16;

export type Workspace = WireWorkspace;

export type WorkspaceMark = Pick<Workspace, "photoVersion" | "pictureUrl">;

export const WORKSPACE_NAME = sql<string>`coalesce((select "owner"."name" from ${user} as "owner" where "owner"."id" = ${organization.personalUserId}), ${organization.name})`;

export const WORKSPACE_OWNER_IMAGE = sql<
  string | null
>`(select "owner"."image" from ${user} as "owner" where "owner"."id" = ${organization.personalUserId})`;

export const FORMER_SLUGS = sql<string>`coalesce((select string_agg("former"."slug", ' ' order by "former"."slug") from ${workspaceFormerSlug} as "former" where "former"."organization_id" = ${organization.id}), '')`;

export const INVITED_BY_NAME = sql<
  string | null
>`(select case when exists(select 1 from ${member} as "inviter_member" where "inviter_member"."organization_id" = ${member.organizationId} and "inviter_member"."user_id" = "accepted"."inviter_id") then "inviter"."name" end from ${invitation} as "accepted" inner join ${user} as "invitee" on "invitee"."id" = ${member.userId} inner join ${user} as "inviter" on "inviter"."id" = "accepted"."inviter_id" where "accepted"."organization_id" = ${member.organizationId} and "accepted"."status" = ${INVITATION_STATUS.ACCEPTED} and lower("accepted"."email") = lower("invitee"."email") order by "accepted"."created_at" desc limit 1)`;

export type WorkspaceStoreEffect<A, E = never> = Effect.Effect<
  A,
  StoreFailure | E,
  DatabaseServices
>;

const OrganizationIdSchema = Schema.Struct({ organizationId: Schema.String });

type InstallationRow = RowOf<typeof findInstallations>;

type ExperimentRow = RowOf<typeof findExperiments>;

const findPersonalWorkspace = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: OrganizationIdSchema,
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ organizationId: organization.id })
        .from(organization)
        .where(eq(organization.personalUserId, userId)),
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
            or(isNull(organization.personalUserId), eq(organization.personalUserId, userId)),
          ),
        )
        .limit(1),
    ),
});

const PERSONAL_USER_KEY = "organization_personal_user_id_key";

const updatePersonalUser = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .update(organization)
        .set({ personalUserId: userId })
        .where(
          and(
            eq(organization.id, organizationId),
            isNull(organization.personalUserId),
            sql`not exists (select 1 from ${organization} as "held" where "held"."personal_user_id" = ${userId})`,
          ),
        ),
    ).pipe(
      Effect.catchIf(
        (failure) => violatesUnique(failure, PERSONAL_USER_KEY),
        () => Effect.void,
      ),
    ),
});

export function managingRole(): SQL {
  return sql`string_to_array(replace(${member.role}, ' ', ''), ',') && array[${sql.join(
    MANAGING_ROLES.map((role) => sql`${role}`),
    sql`, `,
  )}]::text[]`;
}

export class ViewerReach extends Schema.Class<ViewerReach>("ViewerReach")({
  userId: Schema.String,
  organizationIds: Schema.Array(Schema.String),
  managerIds: Schema.Array(Schema.String),
  tokenRepositories: Schema.Array(Schema.String),
  organizationIdsWithUnreadRepositories: Schema.Array(Schema.String),
}) {}

export type Reader = string | ViewerReach;

function idOf(reader: Reader): string;
function idOf(reader: Reader | SQLWrapper): string | SQLWrapper;
function idOf(reader: Reader | SQLWrapper): string | SQLWrapper {
  return reader instanceof ViewerReach ? reader.userId : reader;
}

function heldIn(value: SQLWrapper, held: readonly string[]): SQL {
  return held.length === 0
    ? sql`false`
    : sql`(${isNotNull(value)} and ${livePageKeysIn(value, held)})`;
}

export function workspaceReachableBy(
  userId: Reader | SQLWrapper,
  organizationId: string | SQLWrapper,
): SQL {
  if (userId instanceof ViewerReach) {
    return isSQLWrapper(organizationId)
      ? heldIn(organizationId, userId.organizationIds)
      : sql.raw(String(userId.organizationIds.includes(organizationId)));
  }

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
          and(eq(organization.id, organizationId), workspaceReachableBy(userId, organization.id)),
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
            exists(db.select({ one: task.id }).from(task).where(taskReachedByJoin(userId))),
          ),
        ),
    ),
});

const WorkspaceAgentConversationSchema = Schema.Struct({
  agentId: Schema.String,
  userId: Schema.NullOr(Schema.String),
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
          repository: PRIMARY_REPOSITORY,
          deviceId: sql<
            string | null
          >`case when ${agentTable.machine} = ${AGENT_MACHINE.DEVICE} then ${agentTable.deviceId} end`,
        })
        .from(agentTable)
        .leftJoin(conversations, eq(conversations.id, agentTable.conversationId))
        .where(eq(agentTable.organizationId, organizationId)),
    ),
});

const findWorkspaceTaskIds = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (workspaceId) =>
    Database.use((db) =>
      db.select({ id: task.id }).from(task).where(eq(task.organizationId, workspaceId)),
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
          and(eq(organization.id, organizationId), workspaceReachableBy(userId, organization.id)),
        ),
    ),
});

const findOrganizationLogo = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({
    logo: Schema.NullOr(Schema.String),
    ownerImage: Schema.NullOr(Schema.String),
  }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ logo: organization.logo, ownerImage: WORKSPACE_OWNER_IMAGE })
        .from(organization)
        .where(eq(organization.id, organizationId))
        .limit(1),
    ),
});

const findOrganizationAccounts = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ accountId: Schema.Number }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({ accountId: githubInstallation.accountId })
        .from(githubInstallation)
        .where(
          and(
            eq(githubInstallation.organizationId, organizationId),
            ne(githubInstallation.status, GITHUB_INSTALLATION_STATUS.DELETED),
          ),
        ),
    ),
});

const WorkspaceFaceSchema = Schema.Struct({
  name: Schema.String,
  slug: Schema.String,
  createdAt: Schema.Date,
});

const findWorkspaceFace = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: WorkspaceFaceSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({
          name: WORKSPACE_NAME,
          slug: organization.slug,
          createdAt: organization.createdAt,
        })
        .from(organization)
        .where(eq(organization.id, organizationId))
        .limit(1),
    ),
});

function workspaceRows(db: DatabaseClient, userId: string, organizationId: string) {
  return db
    .select({
      id: organization.id,
      name: WORKSPACE_NAME,
      slug: organization.slug,
      personal: sql<boolean>`${isNotNull(organization.personalUserId)}`,
      role: member.role,
      memberCount: sql<number>`(select count(*)::int from ${member} as "members" where "members"."organization_id" = ${organization.id})`,
      logo: organization.logo,
      ownerImage: WORKSPACE_OWNER_IMAGE,
      formerSlugs: FORMER_SLUGS,
      invitedByName: INVITED_BY_NAME,
      githubApprovalRequest: organization.githubApprovalRequest,
    })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .where(
      and(
        eq(member.userId, userId),
        organizationId === undefined ? undefined : eq(organization.id, organizationId),
      ),
    )
    .orderBy(asc(WORKSPACE_NAME), asc(organization.id));
}

function installationRows(db: DatabaseClient, userId: string, organizationId: string) {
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

const findInstallations = findRows({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  execute: ({ userId, organizationId }) =>
    Database.use((db) => installationRows(db, userId, organizationId)),
});

function experimentRows(db: DatabaseClient, userId: string, organizationId: string) {
  return db
    .select({
      organizationId: SERVED_EXPERIMENT_ROWS.organizationId,
      experiment: SERVED_EXPERIMENT_ROWS.experiment,
      on: SERVED_EXPERIMENT_ROWS.on,
      changedById: SERVED_EXPERIMENT_ROWS.changedBy,
      changedByName: user.name,
      changedAt: SERVED_EXPERIMENT_ROWS.changedAt,
    })
    .from(SERVED_EXPERIMENT_ROWS)
    .innerJoin(member, eq(member.organizationId, SERVED_EXPERIMENT_ROWS.organizationId))
    .leftJoin(user, eq(user.id, SERVED_EXPERIMENT_ROWS.changedBy))
    .where(
      and(
        eq(member.userId, userId),
        organizationId === undefined
          ? undefined
          : eq(SERVED_EXPERIMENT_ROWS.organizationId, organizationId),
      ),
    )
    .orderBy(asc(SERVED_EXPERIMENT_ROWS.experiment));
}

const findExperiments = findRows({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  execute: ({ userId, organizationId }) =>
    Database.use((db) => experimentRows(db, userId, organizationId)),
});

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

const findWorkspace = findRowOption({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  decode: { githubApprovalRequest: Schema.NullOr(GithubApprovalRequestSchema) },
  execute: ({ userId, organizationId }) =>
    Database.use((db) => workspaceRows(db, userId, organizationId)),
});

function photoOfLogo(logo: string | null): WorkspacePhoto | undefined {
  return logo === null ? undefined : workspacePhotoOfDataUrl(logo);
}

function photoVersionOf(logo: string): string {
  return createHash("sha256").update(logo).digest("hex").slice(0, PHOTO_VERSION_CHARS);
}

function markOf(
  logo: string | null,
  installations: readonly { readonly accountId: number }[],
  ownerPicture: string | undefined,
): WorkspaceMark {
  if (logo !== null && photoOfLogo(logo) !== undefined) {
    return { photoVersion: photoVersionOf(logo) };
  }

  const pictureUrl =
    soleGitHubAccountAvatarUrl(installations.map((one) => one.accountId)) ?? ownerPicture;

  return pictureUrl === undefined ? {} : { pictureUrl };
}

function faceOfRow(
  row: RowOf<typeof findWorkspace>,
  installations: readonly InstallationRow[],
): WorkspaceMark {
  return markOf(
    row.logo,
    installations.filter((one) => one.status !== GITHUB_INSTALLATION_STATUS.DELETED),
    pinnedPictureUrl(row.ownerImage),
  );
}

function workspaceOfRow(
  row: RowOf<typeof findWorkspace>,
  installations: readonly InstallationRow[],
  experiments: readonly ExperimentRow[],
): Workspace {
  const githubInstallations = installations.map((installation) => ({
    installationId: installation.installationId,
    login: installation.login,
    active: installation.status === GITHUB_INSTALLATION_STATUS.ACTIVE,
  }));

  const first = githubInstallations.find((one) => one.active) ?? githubInstallations[0];

  const workspace: Workspace = {
    id: row.id,
    name: row.name,
    slug: row.slug,
    role: roleOf(row.role),
    github: first === undefined ? null : { login: first.login, active: first.active },
    githubInstallations,
    ...(row.githubApprovalRequest === null
      ? undefined
      : { githubApprovalRequestedAt: row.githubApprovalRequest.requestedAt.getTime() }),
    memberCount: row.memberCount,
    ...faceOfRow(row, installations),
    ...formerSlugsOf(row.formerSlugs),
    ...(row.invitedByName === null ? undefined : { invitedBy: { name: row.invitedByName } }),
    ...(experiments.length === 0 ? undefined : { experiments: experiments.map(experimentOfRow) }),
    pullRequestFooter: true,
  };

  return row.personal ? { ...workspace, personal: true } : workspace;
}

function spelledSlugOf(name: string): string {
  const spelled = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, WORKSPACE_BOUNDS.MAX_SLUG_CHARS)
    .replace(/-+$/u, "");

  if (spelled === "") return "";

  const own =
    spelled.startsWith(PERSONAL_WORKSPACE_SLUG_PREFIX) || RESERVED_WORKSPACE_SLUGS.has(spelled);

  return own ? `workspace-${spelled}` : spelled;
}

function slugOf(name: string): string {
  return spelledSlugOf(name) || "workspace";
}

type OrganizationLinked = (organizationId: string) => WorkspaceStoreEffect<boolean>;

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

function createLinkedOrganization(
  creation: Omit<WorkspaceCreation, "slug">,
  slugs: readonly [string, ...string[]],
  linked: OrganizationLinked,
  seams: WorkspaceSeams,
): WorkspaceStoreEffect<string, Cause.UnknownError> {
  const [slug, ...rest] = slugs;
  const [next, ...after] = rest;

  if (next !== undefined) {
    return Effect.flatMap(formerSlugHeld(slug), (held) =>
      held
        ? createLinkedOrganization(creation, [next, ...after], linked, seams)
        : madeOrAdopted(creation, slug, [next, ...after], linked, seams),
    );
  }

  return madeOrAdopted(creation, slug, [], linked, seams);
}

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

function isOwnPersonalOrganization(
  userId: string,
  organizationId: string,
): WorkspaceStoreEffect<boolean> {
  return Effect.map(findOwnedPersonalOrganization({ userId, organizationId }), Option.isSome);
}

function readsOnToken(userId: Reader, repository: SQLWrapper): SQL {
  if (userId instanceof ViewerReach) {
    return heldIn(sql`lower(${repository})`, userId.tokenRepositories);
  }

  return exists(
    queryBuilder
      .select({ one: githubRepositoryRead.userId })
      .from(githubRepositoryRead)
      .innerJoin(githubPersonalToken, eq(githubPersonalToken.userId, githubRepositoryRead.userId))
      .where(
        and(
          eq(githubRepositoryRead.userId, userId),
          eq(githubRepositoryRead.repository, sql`lower(${repository})`),
          eq(githubRepositoryRead.readable, true),
          eq(githubPersonalToken.status, GITHUB_TOKEN_STATUS.VERIFIED),
        ),
      ),
  );
}

function unreadTokenRepository(userId: string): SQL | undefined {
  return and(
    workspaceReachableBy(
      workspaceTokenRepository.addedByUserId,
      workspaceTokenRepository.organizationId,
    ),
    not(readsOnToken(userId, workspaceTokenRepository.repository)),
  );
}

function readsEveryTokenRepository(userId: Reader, organizationId: SQLWrapper): SQL {
  if (userId instanceof ViewerReach) {
    return not(heldIn(organizationId, userId.organizationIdsWithUnreadRepositories));
  }

  return notExists(
    queryBuilder
      .select({ one: workspaceTokenRepository.id })
      .from(workspaceTokenRepository)
      .where(
        and(
          eq(workspaceTokenRepository.organizationId, organizationId),
          unreadTokenRepository(userId),
        ),
      ),
  );
}

const findViewerReach = SqlSchema.findOne({
  Request: Schema.String,
  Result: ViewerReach,
  execute: (userId) => {
    const organizations = queryBuilder
      .select({ id: member.organizationId })
      .from(member)
      .where(eq(member.userId, userId));

    const managers = queryBuilder
      .select({ id: managerMember.agentId })
      .from(managerMember)
      .where(eq(managerMember.userId, userId));

    const repositories = queryBuilder
      .select({ repository: githubRepositoryRead.repository })
      .from(githubRepositoryRead)
      .innerJoin(githubPersonalToken, eq(githubPersonalToken.userId, githubRepositoryRead.userId))
      .where(
        and(
          eq(githubRepositoryRead.userId, userId),
          eq(githubRepositoryRead.readable, true),
          eq(githubPersonalToken.status, GITHUB_TOKEN_STATUS.VERIFIED),
        ),
      );

    const unread = queryBuilder
      .selectDistinct({ id: workspaceTokenRepository.organizationId })
      .from(workspaceTokenRepository)
      .where(
        and(
          workspaceReachableBy(userId, workspaceTokenRepository.organizationId),
          unreadTokenRepository(userId),
        ),
      );

    return Database.use((db) =>
      db
        .select({
          userId: sql<string>`${userId}::text`.as("user_id"),
          organizationIds: sql`to_jsonb(array(${organizations}))`.as("organization_ids"),
          managerIds: sql`to_jsonb(array(${managers}))`.as("manager_ids"),
          tokenRepositories: sql`to_jsonb(array(${repositories}))`.as("token_repositories"),
          organizationIdsWithUnreadRepositories: sql`to_jsonb(array(${unread}))`.as("unread"),
        })
        .from(sql`(select 1) as "one"`),
    );
  },
});

export function readViewerReach(db: MemberDatabase): WorkspaceStoreEffect<ViewerReach> {
  return Effect.catchTag(findViewerReach(db.userId), "NoSuchElementError", Effect.die);
}

export interface AgentReachColumns {
  readonly id: SQLWrapper;
  readonly taskId: SQLWrapper;
  readonly kind: SQLWrapper;
  readonly githubAccess: SQLWrapper;
  readonly userId: SQLWrapper;
  readonly organizationId: SQLWrapper;
  readonly managerRole: SQLWrapper;
  readonly servesUserId: SQLWrapper;
}

function agentSeenThroughGitHubBy(userId: Reader, agent: AgentReachColumns = agentTable): SQL {
  const repository = primaryRepositoryOf(agent);
  const readsEvery = readsEveryTokenRepository(userId, agent.organizationId);

  const onApp =
    userId instanceof ViewerReach && userId.organizationIdsWithUnreadRepositories.length === 0
      ? sql`true`
      : sql`(${eq(agent.kind, AGENT_KIND.MANAGER)} or ${isNotNull(repository)} or ${readsEvery})`;

  return sql`(${eq(agent.userId, idOf(userId))} or case when ${eq(agent.githubAccess, GITHUB_ACCESS.APP)} then ${onApp} else ${readsOnToken(userId, repository)} end)`;
}

export function memberOfManager(userId: Reader | SQLWrapper, managerId: SQLWrapper): SQL {
  if (userId instanceof ViewerReach) return heldIn(managerId, userId.managerIds);

  return exists(
    queryBuilder
      .select({ one: managerMember.userId })
      .from(managerMember)
      .where(and(eq(managerMember.agentId, managerId), eq(managerMember.userId, userId))),
  );
}

export function everyoneOpens(managerId: SQLWrapper): SQL {
  return exists(
    queryBuilder
      .select({ one: managerEveryone.agentId })
      .from(managerEveryone)
      .where(eq(managerEveryone.agentId, managerId)),
  );
}

const taskManager = alias(agentTable, "task_manager");

const UNDER_CHIEF_OF_STAFF = exists(
  queryBuilder
    .select({ one: taskManager.id })
    .from(taskManager)
    .where(
      and(
        eq(taskManager.id, task.managerAgentId),
        eq(taskManager.managerRole, MANAGER_ROLE.CHIEF_OF_STAFF),
      ),
    ),
);

export const TASK_IS_PRIVATE = sql<boolean>`(case when ${task.managerAgentId} is null or ${everyoneOpens(task.managerAgentId)} then false else not ${UNDER_CHIEF_OF_STAFF} end)`;

export function taskReadableBy(userId: Reader | SQLWrapper): SQL {
  return sql`(not ${TASK_IS_PRIVATE} or ${memberOfManager(userId, task.managerAgentId)})`;
}

const privateManager = alias(agentTable, "private_manager");

export function firstTaskReader(...people: readonly [SQLWrapper, ...SQLWrapper[]]): SQL<string> {
  const readers = people.map(
    (person) => sql`case when ${taskReadableBy(person)} then ${person} end`,
  );

  const managerOwner = queryBuilder
    .select({ userId: privateManager.userId })
    .from(privateManager)
    .where(eq(privateManager.id, task.managerAgentId));

  return sql<string>`coalesce(${sql.join(readers, sql`, `)}, (${managerOwner}))`;
}

const AGENT_TASK_IS_PRIVATE = exists(
  queryBuilder
    .select({ one: task.id })
    .from(task)
    .where(and(eq(task.id, agentTable.taskId), TASK_IS_PRIVATE)),
);

const AGENT_ITSELF_IS_PRIVATE = sql<boolean>`(${agentTable.kind} = ${AGENT_KIND.MANAGER} and not ${everyoneOpens(agentTable.id)})`;

export const MANAGER_IS_PRIVATE = sql<boolean>`(${AGENT_ITSELF_IS_PRIVATE} and ${agentTable.managerRole} is distinct from ${MANAGER_ROLE.CHIEF_OF_STAFF})`;

export const AGENT_IS_PRIVATE = sql<boolean>`(${AGENT_ITSELF_IS_PRIVATE} or ${AGENT_TASK_IS_PRIVATE})`;

export const TASK_PRIVATE_MANAGER_ID = sql<
  string | null
>`(case when ${TASK_IS_PRIVATE} then ${task.managerAgentId} end)`;

const AGENT_TASK_PRIVATE_MANAGER_ID = queryBuilder
  .select({ managerId: TASK_PRIVATE_MANAGER_ID })
  .from(task)
  .where(eq(task.id, agentTable.taskId));

export const AGENT_PRIVATE_MANAGER_ID = sql<
  string | null
>`(case when ${agentTable.managerRole} is not distinct from ${MANAGER_ROLE.CHIEF_OF_STAFF} then null when ${AGENT_ITSELF_IS_PRIVATE} then ${agentTable.id} else (${AGENT_TASK_PRIVATE_MANAGER_ID}) end)`;

function agentItselfReadableBy(userId: Reader | SQLWrapper, agent: AgentReachColumns): SQL {
  return sql`(${agent.kind} <> ${AGENT_KIND.MANAGER} or ${agent.servesUserId} = ${idOf(userId)} or ${everyoneOpens(agent.id)} or ${memberOfManager(userId, agent.id)})`;
}

export function agentReadableBy(
  userId: Reader | SQLWrapper,
  agent: AgentReachColumns = agentTable,
): SQL {
  const taskReadable = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, agent.taskId), taskReadableBy(userId))),
  );

  return sql`(${agentItselfReadableBy(userId, agent)} and (${agent.taskId} is null or ${taskReadable}))`;
}

export function agentWithheldFrom(viewer: WorkspaceDatabase): SQL<boolean> {
  return sql<boolean>`(${agentTable.id} is not null and not coalesce(${agentReadableBy(viewer.userId)}, false))`;
}

function agentSeenBy(userId: Reader, agent: AgentReachColumns = agentTable): SQL {
  return sql`(${agentSeenThroughGitHubBy(userId, agent)} and ${agentReadableBy(userId, agent)})`;
}

export function agentReachableBy(userId: Reader, agent: AgentReachColumns = agentTable): SQL {
  return sql`(${workspaceReachableBy(userId, agent.organizationId)} and ${agentSeenBy(userId, agent)})`;
}

export function agentVisibleTo(userId: Reader): SQL {
  return sql`(${workspaceReachableBy(userId, agentTable.organizationId)} and ${agentSeenThroughGitHubBy(userId)} and ${agentItselfReadableBy(userId, agentTable)} and ${agentTaskReachedBy(userId)})`;
}

function agentTaskReachedBy(userId: Reader): SQL {
  const taskReached = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, agentTable.taskId), taskReachableBy(userId))),
  );

  return sql`(${isNull(agentTable.taskId)} or ${taskReached})`;
}

const AGENT_TASK_IS_GITHUB_SCOPED = exists(
  queryBuilder
    .select({ one: task.id })
    .from(task)
    .where(and(eq(task.id, agentTable.taskId), ne(task.githubAccess, GITHUB_ACCESS.APP))),
);

const WORKSPACE_HOLDS_TOKEN_REPOSITORY = exists(
  queryBuilder
    .select({ one: workspaceTokenRepository.id })
    .from(workspaceTokenRepository)
    .where(eq(workspaceTokenRepository.organizationId, agentTable.organizationId)),
);

const CODER_OPEN_TO_WORKSPACE = and(
  ne(agentTable.kind, AGENT_KIND.MANAGER),
  not(AGENT_IS_PRIVATE),
  eq(agentTable.githubAccess, GITHUB_ACCESS.APP),
  not(AGENT_TASK_IS_GITHUB_SCOPED),
  or(isNotNull(primaryRepositoryOf(agentTable)), not(WORKSPACE_HOLDS_TOKEN_REPOSITORY)),
);

export function coderOpenToWorkspace(
  db: ScopedDatabase,
  coder: { readonly id: string; readonly organizationId: string },
): WorkspaceStoreEffect<boolean> {
  return Effect.map(
    db.selectAgents(
      { id: agentTable.id },
      and(
        eq(agentTable.id, coder.id),
        eq(agentTable.organizationId, coder.organizationId),
        CODER_OPEN_TO_WORKSPACE,
      ),
    ),
    (rows) => rows.length > 0,
  );
}

function taskSeenBy(userId: Reader): SQL {
  return sql`(${eq(task.githubAccess, GITHUB_ACCESS.APP)} or ${eq(task.userId, idOf(userId))} or ${readsOnToken(userId, task.repository)})`;
}

function taskReachedThrough(userId: Reader, membership: SQL): SQL {
  return sql`(${membership} and ${taskSeenBy(userId)} and ${taskReadableBy(userId)})`;
}

export function taskReachableBy(userId: Reader): SQL {
  return taskReachedThrough(userId, workspaceReachableBy(userId, task.organizationId));
}

export function taskReachedByJoin(userId: string): SQL {
  const membership = sql`(${eq(member.organizationId, task.organizationId)} and ${eq(member.userId, userId)})`;

  return taskReachedThrough(userId, membership);
}

function pageHomeReadableBy(userId: Reader): SQL {
  const agentReached = exists(
    queryBuilder
      .select({ one: agentTable.id })
      .from(agentTable)
      .where(and(eq(agentTable.id, taskPageVersion.agentId), agentReachableBy(userId))),
  );

  const taskReadable = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, taskPageVersion.taskId), taskReadableBy(userId))),
  );

  return sql`case when ${isNotNull(taskPageVersion.taskId)} then ${taskReadable} else (${isNull(taskPageVersion.agentId)} or ${agentReached}) end`;
}

export function pageReadableBy(userId: Reader): SQL {
  return sql`(${workspaceReachableBy(userId, taskPageVersion.workspaceId)} and ${pageHomeReadableBy(userId)})`;
}

export function pageRevisableIn(userId: string, workspaceId: string): SQL {
  return and(pageReadableBy(userId), eq(taskPageVersion.workspaceId, workspaceId)) ?? sql`false`;
}

export function reachableAgentRow(userId: string, agentId: string): SQL {
  return and(eq(agentTable.id, agentId), agentReachableBy(userId)) ?? sql`false`;
}

export function reachableTask(userId: string, taskId: string): SQL | undefined {
  return and(eq(task.id, taskId), taskReachableBy(userId));
}

export function personalWorkspaceOf(userId: string): WorkspaceStoreEffect<Option.Option<string>> {
  return Effect.map(
    findPersonalWorkspace(userId),
    Option.map((row) => row.organizationId),
  );
}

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

    yield* updatePersonalUser({ userId, organizationId });

    return yield* personalWorkspaceOf(userId);
  });
}

const findManagerMember = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, managerId: Schema.String }),
  Result: Schema.Struct({ userId: Schema.String }),
  execute: ({ userId, managerId }) =>
    Database.use((db) =>
      db
        .select({ userId: managerMember.userId })
        .from(managerMember)
        .where(and(eq(managerMember.agentId, managerId), eq(managerMember.userId, userId))),
    ),
});

export function isManagerMember(userId: string, managerId: string): WorkspaceStoreEffect<boolean> {
  return Effect.map(findManagerMember({ userId, managerId }), Option.isSome);
}

export function isWorkspaceMember(
  userId: string,
  organizationId: string,
): WorkspaceStoreEffect<boolean> {
  return Effect.map(findMemberWorkspace({ userId, organizationId }), Option.isSome);
}

export function reachesWorkspace(
  db: ScopedDatabase,
  workspaceId: string,
): WorkspaceStoreEffect<boolean> {
  return Effect.map(
    db.selectWorkspaces({ id: organization.id }, eq(organization.id, workspaceId)),
    (rows) => rows.length > 0,
  );
}

export function claimSoleWorkspace(
  userId: string,
  organizationId: string,
): WorkspaceStoreEffect<void> {
  return updateSoleMemberToOwner({ userId, organizationId });
}

const findVisibleManagerIds = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ id: Schema.String }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id })
        .from(agentTable)
        .where(and(eq(agentTable.kind, AGENT_KIND.MANAGER), agentVisibleTo(userId))),
    ),
});

export function visibleManagerIds(userId: string): WorkspaceStoreEffect<readonly string[]> {
  return Effect.map(findVisibleManagerIds(userId), (rows) => rows.map((row) => row.id));
}

export function memberWorkspaceIds(userId: string): WorkspaceStoreEffect<readonly string[]> {
  return Effect.map(findMemberWorkspaceIds(userId), (rows) =>
    rows.map((row) => row.organizationId),
  );
}

export function workspacesWithTasks(userId: string): WorkspaceStoreEffect<readonly string[]> {
  return Effect.map(findWorkspacesWithTasks(userId), (rows) =>
    rows.map((row) => row.organizationId),
  );
}

export type WorkspaceAgentConversation = typeof WorkspaceAgentConversationSchema.Type;

export function workspaceAgentConversations(
  organizationId: string,
): WorkspaceStoreEffect<readonly WorkspaceAgentConversation[]> {
  return findWorkspaceAgentConversations(organizationId);
}

export function workspaceTaskIds(workspaceId: string): WorkspaceStoreEffect<readonly string[]> {
  return Effect.map(findWorkspaceTaskIds(workspaceId), (rows) => rows.map(({ id }) => id));
}

const LOGO_BYTES = sql`decode(replace(${organization.logo}, ${"\\"}, ${"\\\\"}), 'escape')`;

const LOGO_PAYLOAD = sql`substring(${organization.logo} from position(',' in ${organization.logo}) + 1)`;

const LOGO_HEAD = sql`decode(left(${LOGO_PAYLOAD}, 16), 'base64')`;

const LOGO_IS_PHOTO = sql<boolean>`case when coalesce(${organization.logo} ~ ${`^data:(${Object.values(WORKSPACE_PHOTO_TYPE).join("|")});base64,[A-Za-z0-9+/]+={0,2}$`}, false) and length(${LOGO_PAYLOAD}) % 4 = 0 then case split_part(substring(${organization.logo} from 6), ';', 1)
  when ${WORKSPACE_PHOTO_TYPE.PNG} then substring(${LOGO_HEAD} from 1 for 8) = '\\x89504e470d0a1a0a'::bytea
  when ${WORKSPACE_PHOTO_TYPE.JPEG} then substring(${LOGO_HEAD} from 1 for 3) = '\\xffd8ff'::bytea
  when ${WORKSPACE_PHOTO_TYPE.WEBP} then substring(${LOGO_HEAD} from 1 for 4) = '\\x52494646'::bytea and substring(${LOGO_HEAD} from 9 for 4) = '\\x57454250'::bytea
  else false end else false end`;

export const LIVE_PHOTO_VERSION = sql<
  string | null
>`case when ${LOGO_IS_PHOTO} then left(encode(sha256(${LOGO_BYTES}), 'hex'), ${PHOTO_VERSION_CHARS}) end`;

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

export function readWorkspaceMark(
  organizationId: string,
): WorkspaceStoreEffect<Option.Option<WorkspaceMark>> {
  return Effect.gen(function* () {
    const found = yield* findOrganizationLogo(organizationId);

    if (Option.isNone(found)) return Option.none();
    const installations = yield* findOrganizationAccounts(organizationId);

    return Option.some(
      markOf(found.value.logo, installations, pinnedPictureUrl(found.value.ownerImage)),
    );
  });
}

export function readVersionedWorkspacePhoto(
  organizationId: string,
  photoVersion: string,
): WorkspaceStoreEffect<Option.Option<WorkspacePhoto>> {
  return Effect.map(findOrganizationLogo(organizationId), (found) =>
    Option.flatMap(found, ({ logo }) =>
      logo === null || photoVersionOf(logo) !== photoVersion
        ? Option.none()
        : Option.fromNullishOr(photoOfLogo(logo)),
    ),
  );
}

export function readWorkspacePhoto(
  userId: string,
  organizationId: string,
): WorkspaceStoreEffect<Option.Option<WorkspacePhoto>> {
  return Effect.map(findWorkspaceLogo({ userId, organizationId }), (found) =>
    Option.flatMap(found, (row) => Option.fromNullishOr(photoOfLogo(row.logo))),
  );
}

export type WorkspaceFace = typeof WorkspaceFaceSchema.Type;

export function readWorkspaceFace(
  organizationId: string,
): WorkspaceStoreEffect<Option.Option<WorkspaceFace>> {
  return findWorkspaceFace(organizationId);
}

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

export function readAccountName(userId: string): WorkspaceStoreEffect<string | undefined> {
  return Effect.map(readAccountNames([userId]), (names) => names.get(userId));
}

const ITEM_WORKSPACE = sql<string>`${inboxItem.organizationId}`;

function itemAgentSeenBy(userId: Reader): SQL {
  const agentSeen = userId instanceof ViewerReach ? agentReachableBy(userId) : agentSeenBy(userId);

  const seen = exists(
    queryBuilder
      .select({ one: agentTable.id })
      .from(agentTable)
      .where(and(eq(agentTable.id, inboxItem.agentId), agentSeen)),
  );

  return sql`(${isNull(inboxItem.agentId)} or ${seen})`;
}

export function itemReachableBy(userId: Reader): SQL {
  return sql`(${workspaceReachableBy(userId, ITEM_WORKSPACE)} and ${itemAgentSeenBy(userId)})`;
}

export function itemVisibleTo(userId: Reader): SQL {
  const taskReached = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, inboxItem.taskId), taskReachableBy(userId))),
  );

  return sql`(${itemReachableBy(userId)} and (${isNull(inboxItem.taskId)} or ${taskReached}))`;
}
