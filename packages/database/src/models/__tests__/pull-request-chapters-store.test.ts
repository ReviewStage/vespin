import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { PULL_REQUEST_CHAPTERS_STATUS } from "../../pull-request-chapters-vocabulary.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openWorkspace } from "../../testing/index.js";
import {
  CHAPTER_CLAIM_OUTCOME,
  type ChapterClaim,
  type ChapterClaimAnswer,
  type ChapterGenerationRequest,
  claimChapterGeneration,
  finishChapterGeneration,
  latestPullRequestChapters,
} from "../pull-request-chapters-store.js";

/**
 * A pull request's chapters over a real dialect: the newest claim reads
 * whatever its head; a claim inserts, takes over a finished or failed row,
 * or one generating past the bound, and answers busy within it; of claims at
 * once exactly one is claimed; a finish or a failure lands only under the
 * claim still holding the row; and a workspace reads none of another's.
 *
 * Synthetic accounts, workspaces, commits, and chapters throughout.
 */

const AT = Date.UTC(2026, 9, 19, 12);
const at = (minutes: number) => new Date(AT + minutes * 60_000);

const REPOSITORY = "acme/widgets";
const NUMBER = 42;
const BASE = "b".repeat(40);
const HEAD = "1".repeat(40);
const MODEL = "test-model";
const CHAPTERS = { chapters: [{ title: "Synthetic chapter" }] };

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

/** A member and the workspace they own, with a Generate for the pull request's head at the instant given. */
const openPullRequest = Effect.gen(function* () {
  const requestedBy = yield* openAccount;
  const organizationId = yield* openWorkspace(requestedBy);

  const generate = (now: Date, headSha: string = HEAD): ChapterGenerationRequest => ({
    organizationId,
    repository: REPOSITORY,
    pullRequestNumber: NUMBER,
    baseSha: BASE,
    headSha,
    requestedBy,
    now,
  });

  return { organizationId, requestedBy, generate };
});

const claimedOf = (answer: ChapterClaimAnswer): ChapterClaim => {
  assert.equal(answer.outcome, CHAPTER_CLAIM_OUTCOME.CLAIMED);
  assert.ok(answer.outcome === CHAPTER_CLAIM_OUTCOME.CLAIMED);

  return answer.claim;
};

const latestOf = (organizationId: string) =>
  Effect.map(latestPullRequestChapters(organizationId, REPOSITORY, NUMBER), Option.getOrThrow);

it.layer(getTestDB())("the pull request chapters store", (it) => {
  it.effect("a workspace reads none of another's chapters, and its claim is its own", () =>
    Effect.gen(function* () {
      const one = yield* openPullRequest;
      const other = yield* openPullRequest;
      const claim = claimedOf(yield* claimChapterGeneration(one.generate(at(0))));
      yield* finishChapterGeneration(claim, { model: MODEL, chapters: CHAPTERS, now: at(1) });

      const read = yield* latestPullRequestChapters(other.organizationId, REPOSITORY, NUMBER);
      const ownClaim = yield* claimChapterGeneration(other.generate(at(1)));
      const kept = yield* latestOf(one.organizationId);

      assert.ok(Option.isNone(read), "another workspace's chapters read as none");
      assert.equal(ownClaim.outcome, CHAPTER_CLAIM_OUTCOME.CLAIMED);
      assert.notEqual(claimedOf(ownClaim).id, claim.id, "each workspace keeps a row of its own");
      assert.deepEqual(
        [kept.status, kept.chapters],
        [PULL_REQUEST_CHAPTERS_STATUS.READY, CHAPTERS],
      );
    }),
  );
});
