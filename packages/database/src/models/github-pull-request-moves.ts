import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { githubPullRequestMove } from "../schemas/github-pull-request-move.js";

type MoveEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface MovedPullRequest {
  readonly number: number;
  readonly head?: { readonly ref: string; readonly sha: string } | undefined;
}

export const PULL_REQUEST_MOVE = {
  CHECKS: "checks",
  OVERVIEW: "overview",
} as const;

export type PullRequestMove = (typeof PULL_REQUEST_MOVE)[keyof typeof PULL_REQUEST_MOVE];

const MovedSchema = Schema.Struct({
  repositoryId: Schema.Number,
  pullRequests: Schema.NonEmptyArray(
    Schema.Struct({
      number: Schema.Int,
      headRef: Schema.NullOr(Schema.String),
      headSha: Schema.NullOr(Schema.String),
    }),
  ),
  at: Schema.Date,
  overview: Schema.Boolean,
});

const movedPast = (at: Date) =>
  sql`greatest(${at.toISOString()}::timestamptz, ${githubPullRequestMove.movedAt} + interval '1 millisecond')`;

const upsertMoved = SqlSchema.void({
  Request: MovedSchema,
  execute: ({ repositoryId, pullRequests, at, overview }) =>
    Database.use((db) =>
      db
        .insert(githubPullRequestMove)
        .values(
          pullRequests.map(({ number, headRef, headSha }) => ({
            repositoryId,
            number,
            headRef,
            headSha,
            movedAt: at,
            overviewMovedAt: overview ? at : null,
          })),
        )
        .onConflictDoUpdate({
          target: [githubPullRequestMove.repositoryId, githubPullRequestMove.number],
          set: {
            movedAt: movedPast(at),
            overviewMovedAt: overview
              ? movedPast(at)
              : sql`${githubPullRequestMove.overviewMovedAt}`,
            headRef: sql`coalesce(excluded.head_ref, ${githubPullRequestMove.headRef})`,
            headSha: sql`coalesce(excluded.head_sha, ${githubPullRequestMove.headSha})`,
          },
        }),
    ),
});

const updateHeadsMoved = SqlSchema.void({
  Request: Schema.Struct({
    repositoryId: Schema.Number,
    branches: Schema.NonEmptyArray(Schema.String),
    at: Schema.Date,
  }),
  execute: ({ repositoryId, branches, at }) =>
    Database.use((db) =>
      db
        .update(githubPullRequestMove)
        .set({ movedAt: movedPast(at) })
        .where(
          and(
            eq(githubPullRequestMove.repositoryId, repositoryId),
            inArray(githubPullRequestMove.headRef, branches),
          ),
        ),
    ),
});

export function notePullRequestsMoved(
  repositoryId: number,
  pullRequests: readonly MovedPullRequest[],
  at: Date,
  move: PullRequestMove,
): MoveEffect<void> {
  const named = new Map(pullRequests.map(({ number, head }) => [number, head]));

  const [first, ...rest] = [...named].map(([number, head]) => ({
    number,
    headRef: head?.ref ?? null,
    headSha: head?.sha ?? null,
  }));

  if (first === undefined) return Effect.void;

  return upsertMoved({
    repositoryId,
    pullRequests: [first, ...rest],
    at,
    overview: move === PULL_REQUEST_MOVE.OVERVIEW,
  });
}

export function noteHeadsMoved(
  repositoryId: number,
  branches: readonly string[],
  at: Date,
): MoveEffect<void> {
  const [first, ...rest] = branches;

  if (first === undefined) return Effect.void;

  return updateHeadsMoved({ repositoryId, branches: [first, ...rest], at });
}
