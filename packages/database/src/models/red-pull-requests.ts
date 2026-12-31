import { AGENT_KIND, CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { TASK_SETTLED } from "@repo/features/task-wire";
import { TURN_UNFINISHED } from "@repo/wire";
import {
  and,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lt,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { agentPullRequest } from "../schemas/agent-pull-request.js";
import { agentWakeupTable } from "../schemas/agent-wakeup.js";
import { redPullRequestNotice } from "../schemas/red-pull-request-notice.js";
import { turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { repositoryIdNamed } from "./repository-ids.js";

type RedPullRequestEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface RedPullRequestCandidate {
  readonly organizationId: string;
  readonly repository: string;
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly agentId: string;
  readonly agentUserId: string;
  readonly taskId: string;
  readonly taskName: string;
  readonly managerAgentId: string;
  readonly managerUserId: string;
}

const prAgent = alias(agentTable, "red_pr_agent");
const manager = alias(agentTable, "red_pr_manager");
const sibling = alias(agentPullRequest, "red_pr_sibling");
const siblingAgent = alias(agentTable, "red_pr_sibling_agent");

const SIBLING_AT_WORK = or(
  exists(
    queryBuilder
      .select({ id: turns.id })
      .from(turns)
      .where(
        and(
          eq(turns.conversationId, siblingAgent.conversationId),
          inArray(turns.status, [...TURN_UNFINISHED]),
        ),
      ),
  ),
  exists(
    queryBuilder
      .select({ id: agentWakeupTable.id })
      .from(agentWakeupTable)
      .where(eq(agentWakeupTable.agentId, siblingAgent.id)),
  ),
);

const AGENT_AT_WORK_ON_IT = queryBuilder
  .select({ id: siblingAgent.id })
  .from(sibling)
  .innerJoin(siblingAgent, eq(siblingAgent.id, sibling.agentId))
  .where(
    and(
      sql`lower(${sibling.repository}) = lower(${agentPullRequest.repository})`,
      eq(sibling.number, agentPullRequest.number),
      eq(siblingAgent.organizationId, prAgent.organizationId),
      SIBLING_AT_WORK,
    ),
  );

const CandidateSchema = Schema.Struct({
  organizationId: Schema.String,
  repository: Schema.String,
  number: Schema.Number,
  title: Schema.String,
  url: Schema.String,
  agentId: Schema.String,
  agentUserId: Schema.String,
  taskId: Schema.String,
  taskName: Schema.String,
  managerAgentId: Schema.String,
  managerUserId: Schema.String,
});

const NOTICED_ON_DAY = (day: string) =>
  queryBuilder
    .select({ number: redPullRequestNotice.number })
    .from(redPullRequestNotice)
    .where(
      and(
        eq(redPullRequestNotice.organizationId, prAgent.organizationId),
        eq(redPullRequestNotice.repository, sql`lower(${agentPullRequest.repository})`),
        eq(redPullRequestNotice.number, agentPullRequest.number),
        eq(redPullRequestNotice.day, day),
      ),
    );

const MANAGED_OPEN_PULL_REQUESTS = and(
  eq(agentPullRequest.state, PULL_REQUEST_STATE.OPEN),
  not(inArray(task.status, [...TASK_SETTLED])),
  not(exists(AGENT_AT_WORK_ON_IT)),
);

const managedPullRequests = (where: SQL | undefined, order: SQL, limit: number) =>
  Database.use((db) =>
    db
      .select({
        organizationId: prAgent.organizationId,
        repository: agentPullRequest.repository,
        number: agentPullRequest.number,
        title: sql<string>`coalesce(${agentPullRequest.pullRequest} ->> 'title', '')`,
        url: sql<string>`coalesce(${agentPullRequest.pullRequest} ->> 'url', '')`,
        agentId: prAgent.id,
        agentUserId: prAgent.userId,
        taskId: task.id,
        taskName: task.name,
        managerAgentId: manager.id,
        managerUserId: manager.userId,
      })
      .from(agentPullRequest)
      .innerJoin(prAgent, eq(prAgent.id, agentPullRequest.agentId))
      .innerJoin(task, eq(task.id, prAgent.taskId))
      .innerJoin(
        manager,
        and(
          eq(manager.id, task.managerAgentId),
          eq(manager.organizationId, task.organizationId),
          eq(manager.kind, AGENT_KIND.MANAGER),
          isNull(manager.archivedAt),
        ),
      )
      .where(
        and(
          isNotNull(prAgent.userId),
          isNotNull(manager.userId),
          MANAGED_OPEN_PULL_REQUESTS,
          where,
        ),
      )
      .orderBy(order, desc(prAgent.createdAt))
      .limit(limit),
  );

const findCandidates = SqlSchema.findAll({
  Request: Schema.Struct({ day: Schema.String, limit: Schema.Number }),
  Result: CandidateSchema,
  execute: ({ day, limit }) =>
    managedPullRequests(
      and(
        sql`${agentPullRequest.pullRequest} ->> 'checks' = ${CHECK_SUMMARY.FAILING}`,
        not(exists(NOTICED_ON_DAY(day))),
      ),
      sql`md5(row(${prAgent.organizationId}, lower(${agentPullRequest.repository}), ${agentPullRequest.number}, ${day}::text)::text)`,
      limit,
    ),
});

const findOpenCandidates = SqlSchema.findAll({
  Request: Schema.Struct({ day: Schema.String, limit: Schema.Number }),
  Result: CandidateSchema,
  execute: ({ day, limit }) =>
    managedPullRequests(
      undefined,
      sql`md5(row(${prAgent.organizationId}, lower(${agentPullRequest.repository}), ${day}::text)::text), ${agentPullRequest.number}`,
      limit,
    ),
});

export function openManagedPullRequestCandidates(
  at: Date,
  limit: number,
): RedPullRequestEffect<readonly RedPullRequestCandidate[]> {
  return findOpenCandidates({ day: redPullRequestNoticeDay(at), limit });
}

export function redPullRequestCandidates(
  at: Date,
  limit: number,
): RedPullRequestEffect<readonly RedPullRequestCandidate[]> {
  return findCandidates({ day: redPullRequestNoticeDay(at), limit });
}

export function redPullRequestNoticeDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

export interface RedPullRequestNoticeClaim {
  readonly organizationId: string;
  readonly repository: string;
  readonly number: number;
  readonly managerAgentId: string | null;
  readonly at: Date;
}

const claimNotice = SqlSchema.findAll({
  Request: Schema.Struct({
    organizationId: Schema.String,
    repository: Schema.String,
    number: Schema.Number,
    day: Schema.String,
    managerAgentId: Schema.NullOr(Schema.String),
    at: Schema.Date,
  }),
  Result: Schema.Struct({ number: Schema.Number }),
  execute: ({ organizationId, repository, number, day, managerAgentId, at }) =>
    Database.use((db) =>
      db
        .insert(redPullRequestNotice)
        .values({
          organizationId,
          repository: repository.toLowerCase(),
          repositoryId: repositoryIdNamed(repository),
          number,
          day,
          managerAgentId,
          noticedAt: at,
        })
        .onConflictDoNothing()
        .returning({ number: redPullRequestNotice.number }),
    ),
});

export function claimedRedPullRequestNotice(
  claim: RedPullRequestNoticeClaim,
): RedPullRequestEffect<boolean> {
  return Effect.map(
    claimNotice({ ...claim, day: redPullRequestNoticeDay(claim.at) }),
    (rows) => rows.length > 0,
  );
}

const releaseNotice = SqlSchema.void({
  Request: Schema.Struct({
    organizationId: Schema.String,
    repository: Schema.String,
    number: Schema.Number,
    day: Schema.String,
    managerAgentId: Schema.String,
  }),
  execute: ({ organizationId, repository, number, day, managerAgentId }) =>
    Database.use((db) =>
      db
        .delete(redPullRequestNotice)
        .where(
          and(
            eq(redPullRequestNotice.organizationId, organizationId),
            eq(redPullRequestNotice.repository, repository.toLowerCase()),
            eq(redPullRequestNotice.number, number),
            eq(redPullRequestNotice.day, day),
            eq(redPullRequestNotice.managerAgentId, managerAgentId),
          ),
        ),
    ),
});

export function releasedRedPullRequestNotice(
  claim: RedPullRequestNoticeClaim & { readonly managerAgentId: string },
): RedPullRequestEffect<void> {
  return releaseNotice({ ...claim, day: redPullRequestNoticeDay(claim.at) });
}

const pruneNotices = SqlSchema.void({
  Request: Schema.Struct({ before: Schema.String }),
  execute: ({ before }) =>
    Database.use((db) =>
      db.delete(redPullRequestNotice).where(lt(redPullRequestNotice.day, before)),
    ),
});

export function prunedRedPullRequestNotices(before: Date): RedPullRequestEffect<void> {
  return pruneNotices({ before: redPullRequestNoticeDay(before) });
}
