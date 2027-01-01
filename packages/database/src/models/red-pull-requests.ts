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
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Duration, Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { Redis } from "../core/redis.js";
import { agentTable } from "../schemas/agent.js";
import { agentPullRequest } from "../schemas/agent-pull-request.js";
import { turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";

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
  isNotNull(siblingAgent.wakeupDueAt),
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

const MANAGED_OPEN_PULL_REQUESTS = and(
  eq(agentPullRequest.state, PULL_REQUEST_STATE.OPEN),
  not(inArray(task.status, [...TASK_SETTLED])),
  not(exists(AGENT_AT_WORK_ON_IT)),
);

const managedPullRequests = (where: SQL | undefined, order: SQL, limit: number, offset = 0) =>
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
      .limit(limit)
      .offset(offset),
  );

const findCandidates = SqlSchema.findAll({
  Request: Schema.Struct({ day: Schema.String, limit: Schema.Number, offset: Schema.Number }),
  Result: CandidateSchema,
  execute: ({ day, limit, offset }) =>
    managedPullRequests(
      sql`${agentPullRequest.pullRequest} ->> 'checks' = ${CHECK_SUMMARY.FAILING}`,
      sql`md5(row(${prAgent.organizationId}, lower(${agentPullRequest.repository}), ${agentPullRequest.number}, ${day}::text)::text)`,
      limit,
      offset,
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

export function redPullRequestNoticeDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

export interface RedPullRequestNotice {
  readonly organizationId: string;
  readonly repository: string;
  readonly number: number;
  readonly at: Date;
}

const NOTICE_KEPT_FOR = Duration.hours(48);

const noticeKey = ({ organizationId, repository, number, at }: RedPullRequestNotice) =>
  `red-pull-request-notice:${redPullRequestNoticeDay(at)}:${organizationId}:${repository.toLowerCase()}:${number}`;

const unnoticed = (
  candidates: readonly RedPullRequestCandidate[],
  at: Date,
): RedPullRequestEffect<readonly RedPullRequestCandidate[]> =>
  Effect.gen(function* () {
    if (candidates.length === 0) return [];
    const { use } = yield* Redis;
    const keys = candidates.map((candidate) => noticeKey({ ...candidate, at }));
    const noticed = yield* use((client) => client.mget<(number | null)[]>(keys));

    return candidates.filter((_, index) => noticed[index] === null);
  });

export function redPullRequestCandidates(
  at: Date,
  limit: number,
): RedPullRequestEffect<readonly RedPullRequestCandidate[]> {
  return Effect.gen(function* () {
    const day = redPullRequestNoticeDay(at);
    const kept: RedPullRequestCandidate[] = [];

    for (let offset = 0; kept.length < limit; offset += limit) {
      const page = yield* findCandidates({ day, limit, offset });
      kept.push(...(yield* unnoticed(page, at)));

      if (page.length < limit) break;
    }

    return kept.slice(0, limit);
  });
}

export function claimedRedPullRequestNotice(
  notice: RedPullRequestNotice,
): RedPullRequestEffect<boolean> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;

    const set = yield* use((client) =>
      client.set(noticeKey(notice), 1, { nx: true, ex: Duration.toSeconds(NOTICE_KEPT_FOR) }),
    );

    return set !== null;
  });
}

export function releasedRedPullRequestNotice(
  notice: RedPullRequestNotice,
): RedPullRequestEffect<void> {
  return Effect.gen(function* () {
    const { use } = yield* Redis;
    yield* use((client) => client.del(noticeKey(notice)));
  });
}
