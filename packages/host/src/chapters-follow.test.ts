import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import type { PullRequestChaptersAnswer } from "@repo/features/pull-request-chapters-wire";
import { REPOSITORY_PULL_REQUEST_CALL_FAILURE } from "@repo/features/pull-request-view";
import { Effect } from "effect";
import type { AppRepositoryPullRequestHeld } from "./app-state.js";
import { heldRepositoryChapters } from "./chapters-follow.js";
import { pullRequestRefusals, RepositoryPullRequestKey } from "./pull-request-parts.js";
import { polledLive } from "./testing/polled-live.js";

const USER = "user-dana";

const KEY = new RepositoryPullRequestKey({
  workspaceId: "ws-1",
  repository: "acme/app",
  number: 7,
});

const UNREACHABLE = { failure: REPOSITORY_PULL_REQUEST_CALL_FAILURE.REPOSITORY_NOT_REACHABLE };

const settled = Effect.repeat(Effect.yieldNow, { times: 100 });

function chaptersFollow(answer: () => Effect.Effect<object>, refusals = pullRequestRefusals()) {
  return Effect.gen(function* () {
    const told: AppRepositoryPullRequestHeld<PullRequestChaptersAnswer>[] = [];

    const chapters = yield* heldRepositoryChapters({
      // SAFETY: each case answers either a sealed chapters read or one of its refusals.
      seal: () => answer() as never,
      accountId: () => USER,
      gate: () => true,
      tell: (held) => {
        told.push(held);
      },
      refusals,
    });

    yield* chapters.open;
    yield* chapters.hold(KEY);
    yield* settled;

    const drawn = told.at(-1)?.[KEY.workspaceId]?.[KEY.repository]?.[String(KEY.number)];

    return { failed: drawn?.failed, cause: drawn?.cause };
  });
}

it.effect("chapters refused on their first read keep the failure they were refused with", () =>
  Effect.scoped(
    Effect.gen(function* () {
      assert.deepEqual(yield* chaptersFollow(() => Effect.succeed(UNREACHABLE)), {
        failed: true,
        cause: { _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: UNREACHABLE.failure },
      });
    }),
  ),
);

it.effect(
  "chapters redrawn for a pull request another part was refused say the failure it was refused with",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const live = polledLive(["chapters"]);
        live.set({ chapters: [] });
        const refusals = pullRequestRefusals();
        yield* refusals.refuse(KEY, UNREACHABLE.failure);

        const drawn = yield* chaptersFollow(
          () => Effect.succeed({ ...live.first(), generatable: true }),
          refusals,
        );

        assert.deepEqual(drawn, {
          failed: true,
          cause: { _tag: FAILURE_FACT.HOSTED_REFUSED, refusal: UNREACHABLE.failure },
        });
      }),
    ),
);
