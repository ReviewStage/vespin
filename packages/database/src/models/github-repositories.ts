import {
  and,
  arrayContains,
  eq,
  inArray,
  lt,
  ne,
  or,
  type SQL,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, queryBuilder } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentMilestone } from "../schemas/agent-milestone.js";
import { agentPullRequest } from "../schemas/agent-pull-request.js";
import { agentRepository } from "../schemas/agent-repository.js";
import { automation } from "../schemas/automation.js";
import { githubMentionAgent } from "../schemas/github-mention.js";
import { githubPullRequestMove } from "../schemas/github-pull-request-move.js";
import { githubRepository } from "../schemas/github-repository.js";
import { githubRepositoryRead } from "../schemas/github-repository-read.js";
import {
  hostWorkspaceSeedFailureTable,
  hostWorkspaceSeedTable,
} from "../schemas/host-workspace-seed.js";
import { originLink } from "../schemas/origin.js";
import { pullRequestChapters } from "../schemas/pull-request-chapters.js";
import { redPullRequestNotice } from "../schemas/red-pull-request-notice.js";
import { repositoryPin } from "../schemas/repository-pin.js";
import { task } from "../schemas/task.js";
import { workspaceDriveRepository } from "../schemas/workspace-drive-repository.js";
import { workspaceRepository } from "../schemas/workspace-repository.js";
import {
  workspaceRepositoryRunAction,
  workspaceRepositorySetup,
} from "../schemas/workspace-sandbox-script.js";
import { workspaceSandboxScriptRun } from "../schemas/workspace-sandbox-script-run.js";
import { workspaceTokenRepository } from "../schemas/workspace-token-repository.js";
import { workspaceUncheckedAppRepository } from "../schemas/workspace-unchecked-app-repository.js";
import { repositoryIdNamed, resolvedRepositoryId } from "./repository-ids.js";
import type { TaskStoreEffect } from "./task-store.js";

export interface RepositorySighting {
  readonly id: number;
  readonly fullName: string;
  readonly updatedAt: Date;
  readonly formerly?: string | undefined;
}

const SightingSchema = Schema.Struct({
  id: Schema.Number,
  fullName: Schema.String,
  updatedAt: Schema.Date,
});

const RelabelSchema = Schema.Struct({ from: Schema.String, to: Schema.String });

const insertSeen = SqlSchema.void({
  Request: SightingSchema,
  execute: ({ id, fullName, updatedAt }) =>
    Database.use((db) =>
      db
        .insert(githubRepository)
        .values({ id, fullName, githubUpdatedAt: updatedAt })
        .onConflictDoNothing(),
    ),
});

const lockSeen = SqlSchema.findAll({
  Request: Schema.Struct({ ...SightingSchema.fields, named: Schema.Boolean }),
  Result: SightingSchema,
  execute: ({ id, fullName, named }) =>
    Database.use((db) =>
      db
        .select({
          id: githubRepository.id,
          fullName: githubRepository.fullName,
          updatedAt: githubRepository.githubUpdatedAt,
        })
        .from(githubRepository)
        .where(
          or(
            named
              ? eq(githubRepository.id, id)
              : and(eq(githubRepository.id, id), ne(githubRepository.fullName, fullName)),
            and(ne(githubRepository.id, id), namedAs(githubRepository.fullName, fullName)),
          ),
        )
        .orderBy(githubRepository.id)
        .for("no key update"),
    ),
});

const ReplacementSchema = Schema.Struct({ stale: Schema.Number, live: Schema.Number });

const copyMoves = SqlSchema.void({
  Request: ReplacementSchema,
  execute: ({ stale, live }) =>
    Database.use((db) =>
      db
        .insert(githubPullRequestMove)
        .select((qb) =>
          qb
            .select({
              repositoryId: sql<number>`${live}::bigint`.as("repository_id"),
              number: githubPullRequestMove.number,
              headRef: githubPullRequestMove.headRef,
              headSha: githubPullRequestMove.headSha,
              movedAt: githubPullRequestMove.movedAt,
              overviewMovedAt: githubPullRequestMove.overviewMovedAt,
            })
            .from(githubPullRequestMove)
            .where(eq(githubPullRequestMove.repositoryId, stale)),
        )
        .onConflictDoNothing(),
    ),
});

const deleteCopiedMoves = SqlSchema.void({
  Request: ReplacementSchema,
  execute: ({ stale }) =>
    Database.use((db) =>
      db.delete(githubPullRequestMove).where(eq(githubPullRequestMove.repositoryId, stale)),
    ),
});

const retireName = SqlSchema.void({
  Request: ReplacementSchema,
  execute: ({ stale }) =>
    Database.use((db) =>
      db
        .update(githubRepository)
        .set({ fullName: sql`${githubRepository.fullName} || '#replaced'` })
        .where(eq(githubRepository.id, stale)),
    ),
});

const copyWorkspaceRepositories = SqlSchema.void({
  Request: ReplacementSchema,
  execute: ({ stale, live }) =>
    Database.use((db) =>
      db
        .insert(workspaceRepository)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`gen_random_uuid()`.as("id"),
              organizationId: workspaceRepository.organizationId,
              githubRepositoryId: sql<number>`${live}::bigint`.as("github_repository_id"),
              tokenAddedByUserId: workspaceRepository.tokenAddedByUserId,
              tokenAddedAt: workspaceRepository.tokenAddedAt,
              appCheckedByUserId: sql<null>`null::text`.as("app_checked_by_user_id"),
              appCheckedAt: sql<null>`null::timestamptz`.as("app_checked_at"),
              appUncheckedAt: workspaceRepository.appUncheckedAt,
              setupScript: workspaceRepository.setupScript,
              setupUpdatedAt: workspaceRepository.setupUpdatedAt,
              archiveScript: workspaceRepository.archiveScript,
              createdAt: workspaceRepository.createdAt,
              updatedAt: workspaceRepository.updatedAt,
            })
            .from(workspaceRepository)
            .where(eq(workspaceRepository.githubRepositoryId, stale)),
        )
        .onConflictDoNothing(),
    ),
});

const staleHome = alias(workspaceRepository, "stale_home");

const liveHome = alias(workspaceRepository, "live_home");

const moveRunActions = SqlSchema.void({
  Request: ReplacementSchema,
  execute: ({ stale, live }) =>
    Database.use((db) =>
      db
        .update(workspaceRepositoryRunAction)
        .set({ workspaceRepositoryId: sql`${liveHome.id}` })
        .from(staleHome)
        .innerJoin(liveHome, eq(liveHome.organizationId, staleHome.organizationId))
        .where(
          and(
            eq(workspaceRepositoryRunAction.workspaceRepositoryId, staleHome.id),
            eq(staleHome.githubRepositoryId, stale),
            eq(liveHome.githubRepositoryId, live),
          ),
        ),
    ),
});

const deleteCopiedWorkspaceRepositories = SqlSchema.void({
  Request: ReplacementSchema,
  execute: ({ stale }) =>
    Database.use((db) =>
      db.delete(workspaceRepository).where(eq(workspaceRepository.githubRepositoryId, stale)),
    ),
});

const NAMING_ONE_REPOSITORY = [
  agentTable,
  agentMilestone,
  agentPullRequest,
  agentRepository,
  githubMentionAgent,
  githubRepositoryRead,
  hostWorkspaceSeedFailureTable,
  originLink,
  pullRequestChapters,
  redPullRequestNotice,
  repositoryPin,
  task,
  workspaceDriveRepository,
  workspaceSandboxScriptRun,
] as const;

const LISTING_REPOSITORIES = [automation, hostWorkspaceSeedTable] as const;

function moveRepositoryIds({ stale, live }: typeof ReplacementSchema.Type): TaskStoreEffect<void> {
  return Database.use((db) =>
    Effect.gen(function* () {
      for (const table of NAMING_ONE_REPOSITORY) {
        yield* db.update(table).set({ repositoryId: live }).where(eq(table.repositoryId, stale));
      }

      for (const table of LISTING_REPOSITORIES) {
        yield* db
          .update(table)
          .set({
            repositoryIds: sql`array_replace(${table.repositoryIds}, ${stale}::bigint, ${live}::bigint)`,
          })
          .where(arrayContains(table.repositoryIds, [stale]));
      }
    }),
  );
}

const deleteReplaced = SqlSchema.void({
  Request: ReplacementSchema,
  execute: ({ stale }) =>
    Database.use((db) => db.delete(githubRepository).where(eq(githubRepository.id, stale))),
});

function replaceRepository(stale: number, seen: typeof SightingSchema.Type): TaskStoreEffect<void> {
  const replacement = { stale, live: seen.id };

  return Effect.gen(function* () {
    yield* retireName(replacement);
    yield* insertSeen(seen);
    yield* copyMoves(replacement);
    yield* deleteCopiedMoves(replacement);
    yield* copyWorkspaceRepositories(replacement);
    yield* moveRunActions(replacement);
    yield* deleteCopiedWorkspaceRepositories(replacement);
    yield* moveRepositoryIds(replacement);
    yield* deleteReplaced(replacement);
  });
}

const updateSeen = SqlSchema.void({
  Request: SightingSchema,
  execute: ({ id, fullName, updatedAt }) =>
    Database.use((db) =>
      db
        .update(githubRepository)
        .set({ fullName, githubUpdatedAt: updatedAt })
        .where(eq(githubRepository.id, id)),
    ),
});

function namedAs(column: SQLWrapper, from: string): SQL {
  return sql`lower(${column}) = ${from.toLowerCase()}`;
}

function listsName(column: SQLWrapper, { from, to }: typeof RelabelSchema.Type): SQL {
  return sql`exists (select 1 from jsonb_array_elements_text(${column}) as listed(name) where lower(listed.name) = ${from.toLowerCase()} and listed.name <> ${to})`;
}

function relabeledList(column: SQLWrapper, { from, to }: typeof RelabelSchema.Type): SQL {
  return sql`(select coalesce(jsonb_agg(case when lower(listed.name) = ${from.toLowerCase()} then ${to} else listed.name end order by listed.place), '[]'::jsonb) from jsonb_array_elements_text(${column}) with ordinality as listed(name, place))`;
}

const relabelTasks = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .update(task)
        .set({ repository: to })
        .where(and(namedAs(task.repository, from), ne(task.repository, to))),
    ),
});

const relabelAgents = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .update(agentTable)
        .set({ repository: to })
        .where(and(namedAs(agentTable.repository, from), ne(agentTable.repository, to))),
    ),
});

const relabelAgentRepositories = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .update(agentRepository)
        .set({ repository: to })
        .where(and(namedAs(agentRepository.repository, from), ne(agentRepository.repository, to))),
    ),
});

const relabelAgentPullRequests = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .update(agentPullRequest)
        .set({ repository: to })
        .where(
          and(namedAs(agentPullRequest.repository, from), ne(agentPullRequest.repository, to)),
        ),
    ),
});

const relabelAutomations = SqlSchema.void({
  Request: RelabelSchema,
  execute: (move) =>
    Database.use((db) =>
      db
        .update(automation)
        .set({ repositories: relabeledList(automation.repositories, move) })
        .where(listsName(automation.repositories, move)),
    ),
});

const copyPins = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .insert(repositoryPin)
        .select((qb) =>
          qb
            .select({
              userId: repositoryPin.userId,
              repository: sql<string>`${to}::text`.as("repository"),
              repositoryId: repositoryIdNamed(to).as("repository_id"),
              pinnedAt: sql<Date>`min(${repositoryPin.pinnedAt})`.as("pinned_at"),
            })
            .from(repositoryPin)
            .where(and(namedAs(repositoryPin.repository, from), ne(repositoryPin.repository, to)))
            .groupBy(repositoryPin.userId),
        )
        .onConflictDoUpdate({
          target: [repositoryPin.userId, repositoryPin.repository],
          set: { repositoryId: resolvedRepositoryId(repositoryPin.repositoryId) },
        }),
    ),
});

const deleteRelabeledPins = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .delete(repositoryPin)
        .where(and(namedAs(repositoryPin.repository, from), ne(repositoryPin.repository, to))),
    ),
});

const copyReads = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .insert(githubRepositoryRead)
        .select((qb) =>
          qb
            .select({
              userId: githubRepositoryRead.userId,
              repository: sql<string>`${to.toLowerCase()}::text`.as("repository"),
              repositoryId: repositoryIdNamed(to).as("repository_id"),
              readable: githubRepositoryRead.readable,
              checkedAt: githubRepositoryRead.checkedAt,
            })
            .from(githubRepositoryRead)
            .where(eq(githubRepositoryRead.repository, from.toLowerCase())),
        )
        .onConflictDoUpdate({
          target: [githubRepositoryRead.userId, githubRepositoryRead.repository],
          set: { repositoryId: resolvedRepositoryId(githubRepositoryRead.repositoryId) },
        }),
    ),
});

const deleteRelabeledReads = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from }) =>
    Database.use((db) =>
      db
        .delete(githubRepositoryRead)
        .where(eq(githubRepositoryRead.repository, from.toLowerCase())),
    ),
});

const otherChapters = alias(pullRequestChapters, "other_chapters");

const deleteDuplicateChapters = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db.delete(pullRequestChapters).where(
        and(
          namedAs(pullRequestChapters.repository, from),
          ne(pullRequestChapters.repository, to),
          sql`exists ${queryBuilder
            .select({ one: otherChapters.id })
            .from(otherChapters)
            .where(
              and(
                eq(otherChapters.organizationId, pullRequestChapters.organizationId),
                eq(otherChapters.pullRequestNumber, pullRequestChapters.pullRequestNumber),
                eq(otherChapters.headSha, pullRequestChapters.headSha),
                ne(otherChapters.id, pullRequestChapters.id),
                or(
                  eq(otherChapters.repository, to),
                  and(
                    namedAs(otherChapters.repository, from),
                    or(
                      lt(otherChapters.createdAt, pullRequestChapters.createdAt),
                      and(
                        eq(otherChapters.createdAt, pullRequestChapters.createdAt),
                        lt(otherChapters.id, pullRequestChapters.id),
                      ),
                    ),
                  ),
                ),
              ),
            )}`,
        ),
      ),
    ),
});

const relabelChapters = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .update(pullRequestChapters)
        .set({ repository: to })
        .where(
          and(
            namedAs(pullRequestChapters.repository, from),
            ne(pullRequestChapters.repository, to),
          ),
        ),
    ),
});

const otherTokenRepository = alias(workspaceTokenRepository, "other_token_repository");

const deleteDuplicateTokenRepositories = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db.delete(workspaceTokenRepository).where(
        and(
          namedAs(workspaceTokenRepository.repository, from),
          sql`exists ${queryBuilder
            .select({ one: otherTokenRepository.id })
            .from(otherTokenRepository)
            .where(
              and(
                eq(otherTokenRepository.organizationId, workspaceTokenRepository.organizationId),
                namedAs(otherTokenRepository.repository, to),
                ne(otherTokenRepository.id, workspaceTokenRepository.id),
              ),
            )}`,
        ),
      ),
    ),
});

const relabelTokenRepositories = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .update(workspaceTokenRepository)
        .set({ repository: to })
        .where(
          and(
            namedAs(workspaceTokenRepository.repository, from),
            ne(workspaceTokenRepository.repository, to),
          ),
        ),
    ),
});

const otherUncheckedRepository = alias(
  workspaceUncheckedAppRepository,
  "other_unchecked_repository",
);

const deleteDuplicateUncheckedRepositories = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db.delete(workspaceUncheckedAppRepository).where(
        and(
          namedAs(workspaceUncheckedAppRepository.repository, from),
          sql`exists ${queryBuilder
            .select({ one: otherUncheckedRepository.id })
            .from(otherUncheckedRepository)
            .where(
              and(
                eq(
                  otherUncheckedRepository.organizationId,
                  workspaceUncheckedAppRepository.organizationId,
                ),
                namedAs(otherUncheckedRepository.repository, to),
                ne(otherUncheckedRepository.id, workspaceUncheckedAppRepository.id),
              ),
            )}`,
        ),
      ),
    ),
});

const relabelUncheckedRepositories = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .update(workspaceUncheckedAppRepository)
        .set({ repository: to })
        .where(
          and(
            namedAs(workspaceUncheckedAppRepository.repository, from),
            ne(workspaceUncheckedAppRepository.repository, to),
          ),
        ),
    ),
});

const otherSetup = alias(workspaceRepositorySetup, "other_setup");

const relabelSetups = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .update(workspaceRepositorySetup)
        .set({ repository: to })
        .where(
          and(
            namedAs(workspaceRepositorySetup.repository, from),
            sql`not exists ${queryBuilder
              .select({ one: otherSetup.id })
              .from(otherSetup)
              .where(
                and(
                  eq(otherSetup.organizationId, workspaceRepositorySetup.organizationId),
                  eq(otherSetup.kind, workspaceRepositorySetup.kind),
                  namedAs(otherSetup.repository, to),
                ),
              )}`,
          ),
        ),
    ),
});

const otherRunAction = alias(workspaceRepositoryRunAction, "other_run_action");

const relabelRunActions = SqlSchema.void({
  Request: RelabelSchema,
  execute: ({ from, to }) =>
    Database.use((db) =>
      db
        .update(workspaceRepositoryRunAction)
        .set({ repository: to })
        .where(
          and(
            namedAs(workspaceRepositoryRunAction.repository, from),
            sql`not exists ${queryBuilder
              .select({ one: otherRunAction.id })
              .from(otherRunAction)
              .where(
                and(
                  eq(otherRunAction.organizationId, workspaceRepositoryRunAction.organizationId),
                  namedAs(otherRunAction.repository, to),
                ),
              )}`,
          ),
        ),
    ),
});

function relabel(move: typeof RelabelSchema.Type): TaskStoreEffect<void> {
  return Effect.gen(function* () {
    yield* relabelTasks(move);
    yield* relabelAgents(move);
    yield* relabelAgentRepositories(move);
    yield* relabelAgentPullRequests(move);
    yield* relabelAutomations(move);
    yield* copyPins(move);
    yield* deleteRelabeledPins(move);

    if (move.from.toLowerCase() !== move.to.toLowerCase()) {
      yield* copyReads(move);
      yield* deleteRelabeledReads(move);
      yield* relabelSetups(move);
      yield* relabelRunActions(move);
    }

    yield* deleteDuplicateChapters(move);
    yield* relabelChapters(move);
    yield* deleteDuplicateTokenRepositories(move);
    yield* relabelTokenRepositories(move);
    yield* deleteDuplicateUncheckedRepositories(move);
    yield* relabelUncheckedRepositories(move);
  });
}

export function noteGitHubRepository(sighting: RepositorySighting): TaskStoreEffect<void> {
  const seen = { id: sighting.id, fullName: sighting.fullName, updatedAt: sighting.updatedAt };
  const named = sighting.formerly !== undefined && sighting.formerly !== sighting.fullName;

  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* insertSeen(seen);
        const locked = yield* lockSeen({ ...seen, named });

        if (locked.length === 0 && !named) return;

        if (locked.some(({ updatedAt }) => updatedAt.getTime() > sighting.updatedAt.getTime())) {
          return;
        }

        const stood = locked.find(({ id }) => id === sighting.id);
        const replaced = locked.find(({ id }) => id !== sighting.id);
        const formerNames = new Set<string>();

        if (replaced !== undefined) {
          yield* replaceRepository(replaced.id, seen);
        }

        if (stood !== undefined && stood.fullName !== sighting.fullName) {
          yield* updateSeen(seen);
          formerNames.add(stood.fullName);
        }

        if (named) formerNames.add(sighting.formerly);

        for (const from of formerNames) yield* relabel({ from, to: sighting.fullName });
      }),
    ),
  );
}

const insertUnheld = SqlSchema.void({
  Request: Schema.Array(SightingSchema),
  execute: (sightings) =>
    Database.use((db) =>
      db
        .insert(githubRepository)
        .values(
          sightings.map(({ id, fullName, updatedAt }) => ({
            id,
            fullName,
            githubUpdatedAt: updatedAt,
          })),
        )
        .onConflictDoNothing(),
    ),
});

const findHeld = SqlSchema.findAll({
  Request: Schema.Array(Schema.Number),
  Result: Schema.Struct({ id: Schema.Number, fullName: Schema.String }),
  execute: (ids) =>
    Database.use((db) =>
      db
        .select({ id: githubRepository.id, fullName: githubRepository.fullName })
        .from(githubRepository)
        .where(inArray(githubRepository.id, [...ids])),
    ),
});

function namesFreedFirst(
  sightings: readonly RepositorySighting[],
  held: readonly { readonly id: number; readonly fullName: string }[],
): ReadonlySet<RepositorySighting> {
  const sightingOf = new Map(sightings.map((one) => [one.id, one]));
  const holderOf = new Map(held.map((one) => [one.fullName.toLowerCase(), sightingOf.get(one.id)]));
  const reached = new Set<RepositorySighting>();
  const ordered = new Set<RepositorySighting>();

  const visit = (sighting: RepositorySighting) => {
    if (reached.has(sighting)) return;
    reached.add(sighting);
    const holder = holderOf.get(sighting.fullName.toLowerCase());

    if (holder !== undefined) visit(holder);
    ordered.add(sighting);
  };

  for (const sighting of sightings) visit(sighting);

  return ordered;
}

export function noteGitHubRepositories(
  sightings: readonly RepositorySighting[],
): TaskStoreEffect<void> {
  if (sightings.length === 0) return Effect.void;

  return Effect.gen(function* () {
    yield* insertUnheld(sightings.toSorted((left, right) => left.id - right.id));
    const held = yield* findHeld(sightings.map((one) => one.id));
    const names = new Map(held.map((one) => [one.id, one.fullName]));

    yield* Effect.forEach(
      [...namesFreedFirst(sightings, held)].filter((one) => names.get(one.id) !== one.fullName),
      noteGitHubRepository,
      { discard: true },
    );
  });
}
