import {
  AGENT_KIND,
  AGENT_MILESTONE,
  type AgentMilestoneKind,
  CHECK_SUMMARY,
  PULL_REQUEST_STATE,
  type ReviewState,
} from "@repo/features/agent-wire";
import { TURN_STATUS } from "@repo/wire";
import { type SQL, sql } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../core/query.js";
import { agentTable, type StoredPullRequest } from "../schemas/agent.js";
import { agentMilestone } from "../schemas/agent-milestone.js";
import { turns } from "../schemas/storage.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { repositoryIdNamed } from "./repository-ids.js";

const MILESTONE_BOUNDS = { LISTED: 40, FAILED_CHECKS: 5, CHECK_NAME_CHARS: 120 } as const;

interface PullRequestStep {
  readonly repository: string;
  readonly pullRequest: StoredPullRequest;
  readonly failedChecks: readonly string[];
}

function checkKinds(
  before: StoredPullRequest | undefined,
  now: StoredPullRequest,
): readonly AgentMilestoneKind[] {
  const wasFailing = before?.checks === CHECK_SUMMARY.FAILING;
  const moved = before !== undefined && before.headSha !== now.headSha;
  const ranAgain = now.checks === CHECK_SUMMARY.PENDING || now.checks === CHECK_SUMMARY.PASSING;
  const kinds: AgentMilestoneKind[] = [];

  if (wasFailing && (moved || ranAgain)) kinds.push(AGENT_MILESTONE.CHECKS_RERUN);

  if (now.checks === CHECK_SUMMARY.FAILING && (!wasFailing || moved)) {
    kinds.push(AGENT_MILESTONE.CHECKS_FAILED);
  }

  if (now.checks === CHECK_SUMMARY.PASSING && before?.checks !== CHECK_SUMMARY.PASSING) {
    kinds.push(AGENT_MILESTONE.CHECKS_PASSED);
  }

  return kinds;
}

function stateKinds(
  before: StoredPullRequest | undefined,
  now: StoredPullRequest,
): readonly AgentMilestoneKind[] {
  if (now.state === PULL_REQUEST_STATE.MERGED) return [AGENT_MILESTONE.MERGED];

  if (now.state === PULL_REQUEST_STATE.CLOSED) {
    return before?.state === PULL_REQUEST_STATE.CLOSED ? [] : [AGENT_MILESTONE.CLOSED];
  }

  if (now.queued === before?.queued) return [];

  return [now.queued === true ? AGENT_MILESTONE.QUEUED : AGENT_MILESTONE.DEQUEUED];
}

export function recordPullRequestMilestones(
  agentId: string,
  before: StoredPullRequest | undefined,
  { repository, pullRequest, failedChecks }: PullRequestStep,
  at: Date,
): AgentStoreEffect<void> {
  const kinds = [
    ...(before === undefined ? [AGENT_MILESTONE.PULL_REQUEST_OPENED] : []),
    ...checkKinds(before, pullRequest),
    ...stateKinds(before, pullRequest),
  ];

  if (kinds.length === 0) return Effect.void;

  const named = [...new Set(failedChecks)]
    .slice(0, MILESTONE_BOUNDS.FAILED_CHECKS)
    .map((name) => name.slice(0, MILESTONE_BOUNDS.CHECK_NAME_CHARS));

  return Effect.asVoid(
    Database.use((db) =>
      db.insert(agentMilestone).values(
        kinds.map((kind) => ({
          agentId,
          kind,
          at,
          repository,
          repositoryId: repositoryIdNamed(repository),
          number: pullRequest.number,
          failedChecks: kind === AGENT_MILESTONE.CHECKS_FAILED && named.length > 0 ? named : null,
        })),
      ),
    ),
  );
}

interface ReviewStep {
  readonly repository: string;
  readonly number: number;
  readonly by: string;
  readonly review: ReviewState;
  readonly reviewId: number;
  readonly at: Date;
}

export function recordReviewMilestone(
  agentIds: readonly string[],
  step: ReviewStep,
): AgentStoreEffect<void> {
  if (agentIds.length === 0) return Effect.void;

  return Effect.asVoid(
    Database.use((db) =>
      db
        .insert(agentMilestone)
        .values(
          agentIds.map((agentId) => ({
            ...step,
            repositoryId: repositoryIdNamed(step.repository),
            agentId,
            kind: AGENT_MILESTONE.REVIEWED,
          })),
        )
        .onConflictDoNothing({ target: [agentMilestone.agentId, agentMilestone.reviewId] }),
    ),
  );
}

function milestoneSelect(step: {
  readonly kind: SQL;
  readonly at: SQL;
  readonly seq?: SQL;
  readonly number?: SQL;
  readonly failedChecks?: SQL;
  readonly by?: SQL;
  readonly review?: SQL;
}): SQL {
  const none = sql`null`;

  return sql`select ${step.kind}::text as "kind", ${step.at} as "at", ${step.seq ?? sql`0`}::bigint as "seq", ${step.number ?? none}::int as "number", ${step.failedChecks ?? none}::text[] as "failed_checks", ${step.by ?? none}::text as "by", ${step.review ?? none}::text as "review"`;
}

const TURNS_OF_AGENT = sql`(select ${turns.status} as "status", ${turns.queuedAt} as "queued_at", ${turns.settledAt} as "settled_at", lag(${turns.status}) over (order by ${turns.queuedAt}, ${turns.id}) as "before" from ${turns} where ${turns.conversationId} = ${agentTable.conversationId}) as "agent_turn"`;

const STEPS_OF_AGENT = sql.join(
  [
    milestoneSelect({
      kind: sql`${AGENT_MILESTONE.STARTED}`,
      at: sql`${agentTable.createdAt}`,
    }),
    sql`${milestoneSelect({
      kind: sql`${AGENT_MILESTONE.FAILED}`,
      at: sql`"agent_turn"."settled_at"`,
    })} from ${TURNS_OF_AGENT} where "agent_turn"."status" = ${TURN_STATUS.FAILED} and "agent_turn"."settled_at" is not null`,
    sql`${milestoneSelect({
      kind: sql`${AGENT_MILESTONE.CONTINUED}`,
      at: sql`"agent_turn"."queued_at"`,
    })} from ${TURNS_OF_AGENT} where "agent_turn"."before" = ${TURN_STATUS.FAILED}`,
    sql`${milestoneSelect({
      kind: sql`${agentMilestone.kind}`,
      at: sql`${agentMilestone.at}`,
      seq: sql`${agentMilestone.seq}`,
      number: sql`${agentMilestone.number}`,
      failedChecks: sql`${agentMilestone.failedChecks}`,
      by: sql`${agentMilestone.by}`,
      review: sql`${agentMilestone.review}`,
    })} from ${agentMilestone} where ${agentMilestone.agentId} = ${agentTable.id}`,
  ],
  sql` union all `,
);

export function milestonesOfAgent<Listed>(): SQL<Listed> {
  return sql<Listed>`case when ${agentTable.archivedAt} is null and ${agentTable.kind} = ${AGENT_KIND.CODER} then array(
    select jsonb_strip_nulls(jsonb_build_object(
      'kind', "step"."kind",
      'at', floor(extract(epoch from "step"."at") * 1000)::bigint,
      'number', "step"."number",
      'failedChecks', to_jsonb("step"."failed_checks"),
      'by', "step"."by",
      'review', "step"."review"))
    from (select * from (${STEPS_OF_AGENT}) as "every_step" order by "at" desc, "seq" desc limit ${sql.raw(String(MILESTONE_BOUNDS.LISTED))}) as "step"
    order by "step"."at", "step"."seq") else '{}'::jsonb[] end`;
}
