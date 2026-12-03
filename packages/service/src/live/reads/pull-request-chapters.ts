import { queryBuilder } from "@repo/database/core/query";
import { NEWEST_CLAIM } from "@repo/database/models/pull-request-chapters-store";
import { agentVisibleTo, workspaceReachableBy } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { pullRequestChapters } from "@repo/database/schemas/pull-request-chapters";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  memberSync,
  pullRequestChaptersSync,
  taskSync,
} from "@repo/database/sync/tables";
import type { chapterSchema } from "@repo/features/pull-request-chapters";
import {
  PULL_REQUEST_CHAPTERS_READ,
  REPOSITORY_PULL_REQUEST_CHAPTERS_READ,
} from "@repo/features/pull-request-chapters-live";
import { and, eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import { reachedAgentById } from "../../agents/agent-reach.js";
import { pullRequestNumberOf } from "../../agents/asked-pull-request.js";
import { generatorFor, keptUnder } from "../../chapters/pull-request-chapters-procedures.js";
import { reachedRepository } from "../../github/repository-pull-request.js";
import { HOSTED_REFUSAL } from "../../http/http-effect.js";
import { bindLiveRead, liveRowsStatement, ownOrder } from "../live-read-binding.js";

function pullRequestNumberParam(param: string): number {
  const number = Number(param);

  return Number.isSafeInteger(number) && number > 0 ? number : 0;
}

const CHAPTERS_COLUMNS = {
  ordered: false,
  columns: {
    status: pullRequestChapters.status,
    headSha: pullRequestChapters.headSha,
    baseSha: pullRequestChapters.baseSha,
    failureKind: pullRequestChapters.failureKind,
    model: pullRequestChapters.model,
    chapters: sql<
      readonly (typeof chapterSchema.Encoded)[] | null
    >`${pullRequestChapters.chapters}`,
  },
  instants: { startedAt: pullRequestChapters.startedAt },
} as const;

export const pullRequestChaptersRead = bindLiveRead(PULL_REQUEST_CHAPTERS_READ, {
  reads: [
    pullRequestChaptersSync,
    agentSync,
    taskSync,
    memberSync,
    githubPersonalTokenSync,
    githubRepositoryReadSync,
  ],
  topics: ({ userId, id, workspaceId }) => [
    [TOPIC.WORKSPACE_CHAPTERS, workspaceId],
    [TOPIC.AGENT, id],
    [TOPIC.ACCOUNT, userId],
  ],
  statements: ({ userId, id, number }) => ({
    chapters: liveRowsStatement(
      PULL_REQUEST_CHAPTERS_READ.parts.chapters,
      CHAPTERS_COLUMNS,
      (selection) =>
        ownOrder(
          queryBuilder
            .select(selection)
            .from(pullRequestChapters)
            .innerJoin(
              agentTable,
              and(
                eq(agentTable.organizationId, pullRequestChapters.organizationId),
                eq(agentTable.repository, pullRequestChapters.repository),
              ),
            )
            .where(
              and(
                eq(agentTable.id, id),
                agentVisibleTo(userId),
                eq(pullRequestChapters.pullRequestNumber, pullRequestNumberParam(number)),
              ),
            )
            .orderBy(...NEWEST_CLAIM)
            .limit(1),
        ),
    ),
  }),
  serve: Effect.fnUntraced(function* ({ userId, id, number }) {
    const read = yield* pullRequestNumberOf([number]);

    if (read === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    const { agent } = yield* reachedAgentById(userId, id);
    yield* keptUnder(userId, agent);

    return { workspaceId: agent.organizationId };
  }),
  beside: ({ params }) => generatorFor(params.userId),
});

export const repositoryPullRequestChaptersRead = bindLiveRead(
  REPOSITORY_PULL_REQUEST_CHAPTERS_READ,
  {
    reads: [pullRequestChaptersSync, memberSync, githubPersonalTokenSync, githubRepositoryReadSync],
    topics: ({ userId, workspaceId }) => [
      [TOPIC.WORKSPACE_CHAPTERS, workspaceId],
      [TOPIC.ACCOUNT, userId],
    ],
    statements: ({ userId, workspaceId, fullName, number }) => ({
      chapters: liveRowsStatement(
        REPOSITORY_PULL_REQUEST_CHAPTERS_READ.parts.chapters,
        CHAPTERS_COLUMNS,
        (selection) =>
          ownOrder(
            queryBuilder
              .select(selection)
              .from(pullRequestChapters)
              .where(
                and(
                  eq(pullRequestChapters.organizationId, workspaceId),
                  eq(pullRequestChapters.repository, fullName),
                  eq(pullRequestChapters.pullRequestNumber, pullRequestNumberParam(number)),
                  workspaceReachableBy(userId, workspaceId),
                ),
              )
              .orderBy(...NEWEST_CLAIM)
              .limit(1),
          ),
      ),
    }),
    serve: Effect.fnUntraced(function* ({ userId, workspaceId, repository, number }) {
      const read = yield* pullRequestNumberOf([number]);

      if (read === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
      const { subject } = yield* reachedRepository(userId, { workspaceId, repository });

      return { fullName: subject.repository };
    }),
    beside: ({ params }) => generatorFor(params.userId),
  },
);
