import { createHash, randomBytes } from "node:crypto";
import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import {
  GITHUB_ACCOUNT_TYPE,
  GITHUB_INSTALLATION_STATUS,
  type GitHubAccountType,
  type GitHubInstallationStatus,
} from "@repo/database/github-installation-vocabulary";
import { clearGitHubApprovalRequest } from "@repo/database/models/github-approval-request-store";
import { invalidateMovedMacSeeds } from "@repo/database/models/host-workspace-seeds";
import { WORKSPACE_NAME } from "@repo/database/models/workspace-store";
import { migrateWorkspaceUncheckedAppRepositories } from "@repo/database/models/workspace-unchecked-app-repository-store";
import { member, organization } from "@repo/database/schemas/auth";
import { githubInstallIntent } from "@repo/database/schemas/github-install-intent";
import { githubInstallation } from "@repo/database/schemas/github-installation";
import { managesAs } from "@repo/features/workspace-role";
import { roleOf } from "@repo/features/workspace-wire";
import { and, asc, eq, gt, ne, sql } from "drizzle-orm";
import { DateTime, Duration, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";

const INTENT_LIFETIME = Duration.hours(1);

const STATE_BYTES = 32;

export interface ConnectedInstallation {
  readonly installationId: number;
  readonly accountId: number;
  readonly accountLogin: string;
  readonly accountType: GitHubAccountType;
  readonly suspended: boolean;
}

export const LINK_OUTCOME = {
  LINKED: "linked",
  ALREADY_CONNECTED: "already-connected",
  NOT_PERMITTED: "not-permitted",
} as const;

export type LinkOutcome = (typeof LINK_OUTCOME)[keyof typeof LINK_OUTCOME];

export const MOVE_OUTCOME = {
  MOVED: "moved",
  NOT_FOUND: "not-found",
  NOT_PERMITTED: "not-permitted",
} as const;

export type MoveOutcome = (typeof MOVE_OUTCOME)[keyof typeof MOVE_OUTCOME];

export type ConnectIntent = typeof ConnectIntentSchema.Type;

const ConnectIntentSchema = Schema.Struct({
  userId: Schema.String,
  organizationId: Schema.String,
  installationId: Schema.NullOr(Schema.Number),
  codeVerifier: Schema.NullOr(Schema.String),
});

const InstallationStatusSchema = Schema.Literals(Object.values(GITHUB_INSTALLATION_STATUS));

const WorkspaceInstallationSchema = Schema.Struct({
  installationId: Schema.Number,
  accountLogin: Schema.String,
  status: InstallationStatusSchema,
  updatedAt: Schema.Date,
});

function stateHashOf(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

const insertIntent = SqlSchema.void({
  Request: Schema.Struct({
    stateHash: Schema.String,
    userId: Schema.String,
    organizationId: Schema.String,
    expiresAt: Schema.Date,
    now: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db.insert(githubInstallIntent).values({
        stateHash: row.stateHash,
        userId: row.userId,
        organizationId: row.organizationId,
        expiresAt: row.expiresAt,
        createdAt: row.now,
      }),
    ),
});

const recordAuthorization = SqlSchema.findOneOption({
  Request: Schema.Struct({
    stateHash: Schema.String,
    installationId: Schema.Number,
    codeVerifier: Schema.String,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ stateHash: Schema.String }),
  execute: ({ stateHash, installationId, codeVerifier, now }) =>
    Database.use((db) =>
      db
        .update(githubInstallIntent)
        .set({ installationId, codeVerifier })
        .where(
          and(eq(githubInstallIntent.stateHash, stateHash), gt(githubInstallIntent.expiresAt, now)),
        )
        .returning({ stateHash: githubInstallIntent.stateHash }),
    ),
});

const deleteIntent = SqlSchema.findOneOption({
  Request: Schema.Struct({ stateHash: Schema.String, now: Schema.Date }),
  Result: ConnectIntentSchema,
  execute: ({ stateHash, now }) =>
    Database.use((db) =>
      db
        .delete(githubInstallIntent)
        .where(
          and(eq(githubInstallIntent.stateHash, stateHash), gt(githubInstallIntent.expiresAt, now)),
        )
        .returning({
          userId: githubInstallIntent.userId,
          organizationId: githubInstallIntent.organizationId,
          installationId: githubInstallIntent.installationId,
          codeVerifier: githubInstallIntent.codeVerifier,
        }),
    ),
});

const upsertInstallation = SqlSchema.findOneOption({
  Request: Schema.Struct({
    organizationId: Schema.String,
    installationId: Schema.Number,
    accountId: Schema.Number,
    accountLogin: Schema.String,
    accountType: Schema.Literals(Object.values(GITHUB_ACCOUNT_TYPE)),
    status: InstallationStatusSchema,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ installationId: Schema.Number }),
  execute: (row) => {
    const sameWorkspace = eq(githubInstallation.organizationId, row.organizationId);

    return Database.use((db) =>
      db
        .insert(githubInstallation)
        .values({
          organizationId: row.organizationId,
          installationId: row.installationId,
          accountId: row.accountId,
          accountLogin: row.accountLogin,
          accountType: row.accountType,
          status: row.status,
          createdAt: row.now,
          updatedAt: row.now,
        })
        .onConflictDoUpdate({
          target: githubInstallation.accountId,
          set: {
            organizationId: row.organizationId,
            installationId: row.installationId,
            accountLogin: row.accountLogin,
            accountType: row.accountType,
            status: sql`case when ${sameWorkspace} and ${githubInstallation.installationId} = ${row.installationId} then ${githubInstallation.status} else ${row.status} end`,
            createdAt: sql`case when ${sameWorkspace} then ${githubInstallation.createdAt} else ${row.now} end`,
            updatedAt: row.now,
          },
          setWhere: sql`${sameWorkspace} or ${eq(githubInstallation.status, GITHUB_INSTALLATION_STATUS.DELETED)}`,
        })
        .returning({ installationId: githubInstallation.installationId }),
    );
  },
});

const lockMemberRole = SqlSchema.findOneOption({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  Result: Schema.Struct({ role: Schema.String }),
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select({ role: member.role })
        .from(member)
        .where(and(eq(member.userId, userId), eq(member.organizationId, organizationId)))
        .limit(1)
        .for("share"),
    ),
});

const findInstallationByAccountId = SqlSchema.findOneOption({
  Request: Schema.Number,
  Result: Schema.Struct({
    organizationId: Schema.String,
    accountLogin: Schema.String,
    status: InstallationStatusSchema,
  }),
  execute: (accountId) =>
    Database.use((db) =>
      db
        .select({
          organizationId: githubInstallation.organizationId,
          accountLogin: githubInstallation.accountLogin,
          status: githubInstallation.status,
        })
        .from(githubInstallation)
        .where(eq(githubInstallation.accountId, accountId))
        .limit(1),
    ),
});

const lockInstallationByAccountId = SqlSchema.findOneOption({
  Request: Schema.Number,
  Result: Schema.Struct({
    organizationId: Schema.String,
    accountLogin: Schema.String,
    status: InstallationStatusSchema,
  }),
  execute: (accountId) =>
    Database.use((db) =>
      db
        .select({
          organizationId: githubInstallation.organizationId,
          accountLogin: githubInstallation.accountLogin,
          status: githubInstallation.status,
        })
        .from(githubInstallation)
        .where(eq(githubInstallation.accountId, accountId))
        .limit(1)
        .for("update"),
    ),
});

const lockLiveInstallationsOfWorkspace = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({
    installationId: Schema.Number,
    accountLogin: Schema.String,
    status: InstallationStatusSchema,
  }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({
          installationId: githubInstallation.installationId,
          accountLogin: githubInstallation.accountLogin,
          status: githubInstallation.status,
        })
        .from(githubInstallation)
        .where(
          and(
            eq(githubInstallation.organizationId, organizationId),
            ne(githubInstallation.status, GITHUB_INSTALLATION_STATUS.DELETED),
          ),
        )
        .for("update"),
    ),
});

const moveWorkspaceInstallations = SqlSchema.void({
  Request: Schema.Struct({
    sourceOrganizationId: Schema.String,
    targetOrganizationId: Schema.String,
    now: Schema.Date,
  }),
  execute: ({ sourceOrganizationId, targetOrganizationId, now }) =>
    Database.use((db) =>
      db
        .update(githubInstallation)
        .set({ organizationId: targetOrganizationId, updatedAt: now })
        .where(
          and(
            eq(githubInstallation.organizationId, sourceOrganizationId),
            ne(githubInstallation.status, GITHUB_INSTALLATION_STATUS.DELETED),
          ),
        ),
    ),
});

const transferInstallationByAccountId = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    installationId: Schema.Number,
    accountId: Schema.Number,
    accountLogin: Schema.String,
    accountType: Schema.Literals(Object.values(GITHUB_ACCOUNT_TYPE)),
    status: InstallationStatusSchema,
    now: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(githubInstallation)
        .set({
          organizationId: row.organizationId,
          installationId: row.installationId,
          accountLogin: row.accountLogin,
          accountType: row.accountType,
          status: row.status,
          updatedAt: row.now,
        })
        .where(eq(githubInstallation.accountId, row.accountId)),
    ),
});

function lockTwoMemberRoles(
  userId: string,
  firstOrganizationId: string,
  secondOrganizationId: string,
) {
  const ordered =
    firstOrganizationId < secondOrganizationId
      ? ([firstOrganizationId, secondOrganizationId] as const)
      : ([secondOrganizationId, firstOrganizationId] as const);

  return Effect.gen(function* () {
    const first = yield* lockMemberRole({ userId, organizationId: ordered[0] });
    const second = yield* lockMemberRole({ userId, organizationId: ordered[1] });

    return ordered[0] === firstOrganizationId
      ? { first, second }
      : { first: second, second: first };
  });
}

const findMemberWorkspaceOnOwner = SqlSchema.findOneOption({
  Request: Schema.Struct({
    userId: Schema.String,
    owner: Schema.String,
    excludingOrganizationId: Schema.String,
  }),
  Result: Schema.Struct({ id: Schema.String, name: Schema.String }),
  execute: ({ userId, owner, excludingOrganizationId }) =>
    Database.use((db) =>
      db
        .select({ id: organization.id, name: WORKSPACE_NAME })
        .from(githubInstallation)
        .innerJoin(organization, eq(organization.id, githubInstallation.organizationId))
        .innerJoin(member, eq(member.organizationId, githubInstallation.organizationId))
        .where(
          and(
            eq(member.userId, userId),
            ne(githubInstallation.organizationId, excludingOrganizationId),
            eq(githubInstallation.status, GITHUB_INSTALLATION_STATUS.ACTIVE),
            sql`lower(${githubInstallation.accountLogin}) = lower(${owner})`,
          ),
        )
        .limit(1),
    ),
});

const findInstallationsOfWorkspace = SqlSchema.findAll({
  Request: Schema.String,
  Result: WorkspaceInstallationSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select({
          installationId: githubInstallation.installationId,
          accountLogin: githubInstallation.accountLogin,
          status: githubInstallation.status,
          updatedAt: githubInstallation.updatedAt,
        })
        .from(githubInstallation)
        .where(eq(githubInstallation.organizationId, organizationId))
        .orderBy(asc(githubInstallation.createdAt), asc(githubInstallation.installationId)),
    ),
});

const updateInstallationStatus = SqlSchema.void({
  Request: Schema.Struct({
    installationId: Schema.Number,
    status: Schema.Literals(Object.values(GITHUB_INSTALLATION_STATUS)),
    now: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(githubInstallation)
        .set({ status: row.status, updatedAt: row.now })
        .where(
          and(
            eq(githubInstallation.installationId, row.installationId),
            ne(githubInstallation.status, GITHUB_INSTALLATION_STATUS.DELETED),
          ),
        ),
    ),
});

const mendStatus = SqlSchema.void({
  Request: Schema.Struct({
    installationId: Schema.Number,
    status: Schema.Literals(Object.values(GITHUB_INSTALLATION_STATUS)),
    readAt: Schema.Date,
    now: Schema.Date,
  }),
  execute: (row) =>
    Database.use((db) =>
      db
        .update(githubInstallation)
        .set({ status: row.status, updatedAt: row.now })
        .where(
          and(
            eq(githubInstallation.installationId, row.installationId),
            eq(githubInstallation.updatedAt, row.readAt),
          ),
        ),
    ),
});

export function createConnectIntent(
  userId: string,
  organizationId: string,
): Effect.Effect<string, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const state = randomBytes(STATE_BYTES).toString("base64url");
    const now = yield* DateTime.now;
    yield* insertIntent({
      stateHash: stateHashOf(state),
      userId,
      organizationId,
      expiresAt: DateTime.toDateUtc(DateTime.addDuration(now, INTENT_LIFETIME)),
      now: DateTime.toDateUtc(now),
    });

    return state;
  });
}

export function recordConnectAuthorization(
  state: string,
  installationId: number,
  codeVerifier: string,
): Effect.Effect<boolean, StoreFailure, DatabaseServices> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    Effect.map(
      recordAuthorization({ stateHash: stateHashOf(state), installationId, codeVerifier, now }),
      Option.isSome,
    ),
  );
}

export function spendConnectIntent(
  state: string,
): Effect.Effect<Option.Option<ConnectIntent>, StoreFailure, DatabaseServices> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    deleteIntent({ stateHash: stateHashOf(state), now }),
  );
}

export function linkInstallation(
  organizationId: string,
  installation: ConnectedInstallation,
): Effect.Effect<LinkOutcome, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const { suspended, ...ids } = installation;

    const status = suspended
      ? GITHUB_INSTALLATION_STATUS.SUSPENDED
      : GITHUB_INSTALLATION_STATUS.ACTIVE;

    const written = yield* upsertInstallation({ organizationId, ...ids, status, now });

    if (Option.isNone(written)) return LINK_OUTCOME.ALREADY_CONNECTED;
    yield* clearGitHubApprovalRequest(organizationId);

    return LINK_OUTCOME.LINKED;
  });
}

const finishInstallationMove = Effect.fnUntraced(function* (
  source: string,
  target: string,
  logins: readonly string[],
) {
  yield* migrateWorkspaceUncheckedAppRepositories(source, target, logins);
  yield* clearGitHubApprovalRequest(target);
  yield* invalidateMovedMacSeeds({ organizationId: source, logins });
});

interface InstallationLink {
  readonly outcome: LinkOutcome;
  readonly movedFrom?: string;
}

export function linkInstallationAs(
  userId: string,
  organizationId: string,
  installation: ConnectedInstallation,
): Effect.Effect<InstallationLink, StoreFailure, DatabaseServices> {
  const checked = Effect.gen(function* () {
    const seen = yield* findInstallationByAccountId(installation.accountId);

    if (
      Option.isSome(seen) &&
      seen.value.organizationId !== organizationId &&
      seen.value.status !== GITHUB_INSTALLATION_STATUS.DELETED
    ) {
      const sourceOrganizationId = seen.value.organizationId;

      const { first: sourceStanding, second: targetStanding } = yield* lockTwoMemberRoles(
        userId,
        sourceOrganizationId,
        organizationId,
      );

      if (Option.isNone(targetStanding) || !managesAs(roleOf(targetStanding.value.role))) {
        return { outcome: LINK_OUTCOME.NOT_PERMITTED };
      }

      if (Option.isNone(sourceStanding) || !managesAs(roleOf(sourceStanding.value.role))) {
        return { outcome: LINK_OUTCOME.ALREADY_CONNECTED };
      }

      const locked = yield* lockInstallationByAccountId(installation.accountId);

      if (
        Option.isSome(locked) &&
        locked.value.organizationId === sourceOrganizationId &&
        locked.value.status !== GITHUB_INSTALLATION_STATUS.DELETED
      ) {
        const now = yield* DateTime.nowAsDate;
        const { suspended, ...ids } = installation;

        const status = suspended
          ? GITHUB_INSTALLATION_STATUS.SUSPENDED
          : GITHUB_INSTALLATION_STATUS.ACTIVE;

        yield* transferInstallationByAccountId({ organizationId, ...ids, status, now });
        yield* finishInstallationMove(sourceOrganizationId, organizationId, [
          locked.value.accountLogin,
          installation.accountLogin,
        ]);

        return { outcome: LINK_OUTCOME.LINKED, movedFrom: sourceOrganizationId };
      }

      return { outcome: yield* linkInstallation(organizationId, installation) };
    }

    const standing = yield* lockMemberRole({ userId, organizationId });

    if (Option.isNone(standing) || !managesAs(roleOf(standing.value.role))) {
      return { outcome: LINK_OUTCOME.NOT_PERMITTED };
    }

    return { outcome: yield* linkInstallation(organizationId, installation) };
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(checked));
}

export function moveInstallationsAs(
  userId: string,
  sourceOrganizationId: string,
  targetOrganizationId: string,
): Effect.Effect<MoveOutcome, StoreFailure, DatabaseServices> {
  if (sourceOrganizationId === targetOrganizationId) {
    return Effect.succeed(MOVE_OUTCOME.NOT_FOUND);
  }

  const moved = Effect.gen(function* () {
    const { first: sourceStanding, second: targetStanding } = yield* lockTwoMemberRoles(
      userId,
      sourceOrganizationId,
      targetOrganizationId,
    );

    if (Option.isNone(sourceStanding) || Option.isNone(targetStanding)) {
      return MOVE_OUTCOME.NOT_FOUND;
    }

    if (
      !managesAs(roleOf(sourceStanding.value.role)) ||
      !managesAs(roleOf(targetStanding.value.role))
    ) {
      return MOVE_OUTCOME.NOT_PERMITTED;
    }

    const live = yield* lockLiveInstallationsOfWorkspace(sourceOrganizationId);

    if (!live.some((row) => row.status === GITHUB_INSTALLATION_STATUS.ACTIVE)) {
      return MOVE_OUTCOME.NOT_FOUND;
    }

    const now = yield* DateTime.nowAsDate;
    yield* moveWorkspaceInstallations({ sourceOrganizationId, targetOrganizationId, now });
    yield* finishInstallationMove(
      sourceOrganizationId,
      targetOrganizationId,
      live.map((row) => row.accountLogin),
    );

    return MOVE_OUTCOME.MOVED;
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(moved));
}

export function setInstallationStatus(
  installationId: number,
  status: GitHubInstallationStatus,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    updateInstallationStatus({ installationId, status, now }),
  );
}

export function mendInstallationStatus(
  read: WorkspaceInstallation,
  status: GitHubInstallationStatus,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  return Effect.flatMap(DateTime.nowAsDate, (now) =>
    mendStatus({ installationId: read.installationId, status, readAt: read.updatedAt, now }),
  );
}

export type WorkspaceInstallation = typeof WorkspaceInstallationSchema.Type;

export function installationsOfWorkspace(
  organizationId: string,
): Effect.Effect<readonly WorkspaceInstallation[], StoreFailure, DatabaseServices> {
  return findInstallationsOfWorkspace(organizationId);
}

export function memberWorkspaceOnOwner(
  userId: string,
  owner: string,
  excludingOrganizationId: string,
): Effect.Effect<Option.Option<{ id: string; name: string }>, StoreFailure, DatabaseServices> {
  return findMemberWorkspaceOnOwner({ userId, owner, excludingOrganizationId });
}
