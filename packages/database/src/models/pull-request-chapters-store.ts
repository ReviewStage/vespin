import { and, desc, eq, sql } from "drizzle-orm";
import { Effect, type Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import {
  PULL_REQUEST_CHAPTERS_FAILURE,
  PULL_REQUEST_CHAPTERS_STATUS,
  type PullRequestChaptersFailure,
} from "../pull-request-chapters-vocabulary.js";
import { pullRequestChapters } from "../schemas/pull-request-chapters.js";
import { repositoryIdNamed, resolvedRepositoryId } from "./repository-ids.js";
import { reachesWorkspace } from "./workspace-store.js";

export const CHAPTER_GENERATION_STALE_MS = 5 * 60_000;

export const CHAPTER_CLAIM_OUTCOME = {
  CLAIMED: "claimed",
  BUSY: "busy",
  NOT_REACHED: "not-reached",
} as const;

export type ChapterClaim = RowOf<typeof upsertClaim>;

export type ChapterClaimAnswer =
  | { readonly outcome: typeof CHAPTER_CLAIM_OUTCOME.CLAIMED; readonly claim: ChapterClaim }
  | {
      readonly outcome:
        | typeof CHAPTER_CLAIM_OUTCOME.BUSY
        | typeof CHAPTER_CLAIM_OUTCOME.NOT_REACHED;
    };

export interface ChapterGenerationRequest {
  readonly organizationId: string;
  readonly repository: string;
  readonly pullRequestNumber: number;
  readonly baseSha: string;
  readonly headSha: string;
  readonly now: Date;
}

export type PullRequestChaptersEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const CHAPTERS_ROW_DECODERS = {
  chapters: Schema.Unknown,
};

export type PullRequestChapters = RowOf<typeof findLatest>;

const CHAPTERS_COLUMNS = {
  id: pullRequestChapters.id,
  organizationId: pullRequestChapters.organizationId,
  repository: pullRequestChapters.repository,
  pullRequestNumber: pullRequestChapters.pullRequestNumber,
  baseSha: pullRequestChapters.baseSha,
  headSha: pullRequestChapters.headSha,
  status: pullRequestChapters.status,
  failureKind: pullRequestChapters.failureKind,
  model: pullRequestChapters.model,
  chapters: pullRequestChapters.chapters,
  requestedBy: pullRequestChapters.requestedBy,
  startedAt: pullRequestChapters.startedAt,
  finishedAt: pullRequestChapters.finishedAt,
  createdAt: pullRequestChapters.createdAt,
  updatedAt: pullRequestChapters.updatedAt,
};

export const NEWEST_CLAIM = [
  desc(pullRequestChapters.startedAt),
  desc(pullRequestChapters.createdAt),
  desc(pullRequestChapters.id),
] as const;

const findLatest = findRowOption({
  Request: Schema.Struct({
    db: MemberDatabaseSchema,
    organizationId: Schema.String,
    repository: Schema.String,
    pullRequestNumber: Schema.Number,
  }),
  decode: CHAPTERS_ROW_DECODERS,
  execute: ({ db, organizationId, repository, pullRequestNumber }) =>
    db
      .selectPullRequestChapters(
        CHAPTERS_COLUMNS,
        and(
          eq(pullRequestChapters.organizationId, organizationId),
          eq(pullRequestChapters.repository, repository),
          eq(pullRequestChapters.pullRequestNumber, pullRequestNumber),
        ),
      )
      .orderBy(...NEWEST_CLAIM)
      .limit(1),
});

const upsertClaim = findRows({
  Request: Schema.Struct({
    organizationId: Schema.String,
    repository: Schema.String,
    pullRequestNumber: Schema.Number,
    baseSha: Schema.String,
    headSha: Schema.String,
    requestedBy: Schema.String,
    now: Schema.Date,
    staleBefore: Schema.Date,
  }),
  execute: ({ staleBefore, now, ...request }) =>
    Database.use((db) =>
      db
        .insert(pullRequestChapters)
        .values({
          ...request,
          repositoryId: repositoryIdNamed(request.repository),
          status: PULL_REQUEST_CHAPTERS_STATUS.GENERATING,
          startedAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            pullRequestChapters.organizationId,
            pullRequestChapters.repository,
            pullRequestChapters.pullRequestNumber,
            pullRequestChapters.headSha,
          ],
          set: {
            repositoryId: resolvedRepositoryId(pullRequestChapters.repositoryId),
            baseSha: request.baseSha,
            status: PULL_REQUEST_CHAPTERS_STATUS.GENERATING,
            failureKind: null,
            model: null,
            chapters: null,
            claim: sql`excluded.claim`,
            requestedBy: request.requestedBy,
            startedAt: now,
            finishedAt: null,
            updatedAt: now,
          },
          setWhere: sql`${pullRequestChapters.status} <> ${PULL_REQUEST_CHAPTERS_STATUS.GENERATING} or ${pullRequestChapters.startedAt} < ${staleBefore}`,
        })
        .returning({ id: pullRequestChapters.id, claim: pullRequestChapters.claim }),
    ),
});

function heldBy(id: string, claim: string) {
  return and(
    eq(pullRequestChapters.id, id),
    eq(pullRequestChapters.claim, claim),
    eq(pullRequestChapters.status, PULL_REQUEST_CHAPTERS_STATUS.GENERATING),
  );
}

const SettleSchema = Schema.Struct({
  id: Schema.String,
  claim: Schema.String,
  now: Schema.Date,
});

const settleReady = SqlSchema.findAll({
  Request: Schema.Struct({
    ...SettleSchema.fields,
    model: Schema.String,
    chapters: Schema.Unknown,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, claim, now, model, chapters }) =>
    Database.use((db) =>
      db
        .update(pullRequestChapters)
        .set({
          status: PULL_REQUEST_CHAPTERS_STATUS.READY,
          model,
          chapters,
          failureKind: null,
          finishedAt: now,
          updatedAt: now,
        })
        .where(heldBy(id, claim))
        .returning({ id: pullRequestChapters.id }),
    ),
});

const settleFailed = SqlSchema.findAll({
  Request: Schema.Struct({
    ...SettleSchema.fields,
    failureKind: Schema.Literals(Object.values(PULL_REQUEST_CHAPTERS_FAILURE)),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, claim, now, failureKind }) =>
    Database.use((db) =>
      db
        .update(pullRequestChapters)
        .set({
          status: PULL_REQUEST_CHAPTERS_STATUS.FAILED,
          failureKind,
          model: null,
          chapters: null,
          finishedAt: now,
          updatedAt: now,
        })
        .where(heldBy(id, claim))
        .returning({ id: pullRequestChapters.id }),
    ),
});

export function latestPullRequestChapters(
  db: MemberDatabase,
  workspaceId: string,
  repository: string,
  pullRequestNumber: number,
): PullRequestChaptersEffect<Option.Option<PullRequestChapters>> {
  return findLatest({ db, organizationId: workspaceId, repository, pullRequestNumber });
}

export function claimChapterGeneration(
  db: MemberDatabase,
  request: ChapterGenerationRequest,
): PullRequestChaptersEffect<ChapterClaimAnswer> {
  return Effect.gen(function* () {
    if (!(yield* reachesWorkspace(db, request.organizationId))) {
      return { outcome: CHAPTER_CLAIM_OUTCOME.NOT_REACHED };
    }

    const staleBefore = new Date(request.now.getTime() - CHAPTER_GENERATION_STALE_MS);
    const [claimed] = yield* upsertClaim({ ...request, requestedBy: db.userId, staleBefore });

    return claimed === undefined
      ? { outcome: CHAPTER_CLAIM_OUTCOME.BUSY }
      : { outcome: CHAPTER_CLAIM_OUTCOME.CLAIMED, claim: claimed };
  });
}

export function finishChapterGeneration(
  claim: ChapterClaim,
  made: { readonly model: string; readonly chapters: unknown; readonly now: Date },
): PullRequestChaptersEffect<boolean> {
  return Effect.map(settleReady({ ...claim, ...made }), (rows) => rows.length > 0);
}

export function failChapterGeneration(
  claim: ChapterClaim,
  failureKind: PullRequestChaptersFailure,
  now: Date,
): PullRequestChaptersEffect<boolean> {
  return Effect.map(settleFailed({ ...claim, failureKind, now }), (rows) => rows.length > 0);
}
