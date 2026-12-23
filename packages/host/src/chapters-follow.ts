import { type FailureFacts, refusedFacts } from "@repo/features/failure-facts";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type ChaptersGenerator,
  type PullRequestChaptersLiveAnswer,
  pullRequestChaptersOfLive,
  REPOSITORY_PULL_REQUEST_CHAPTERS_READ,
  sameGenerator,
} from "@repo/features/pull-request-chapters-live";
import {
  type PullRequestChaptersAnswer,
  pullRequestChaptersAnswerSchema,
} from "@repo/features/pull-request-chapters-wire";
import { Effect, Option, type Scope } from "effect";
import { type AppRepositoryPullRequestHeld, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import { pushedFailure, pushLive } from "./live-push.js";
import {
  deniedFailure,
  KEPT_PULL_REQUEST_READ,
  keptKeyOf,
  type PullRequestRefusals,
  type RepositoryPullRequestKey,
} from "./pull-request-parts.js";

interface ChaptersUnanswered {
  readonly failure: string;
}

export interface ChaptersFollowDependencies {
  readonly seal: (
    key: RepositoryPullRequestKey,
    poll: boolean,
    userId: string,
    after?: string,
  ) => Effect.Effect<PullRequestChaptersLiveAnswer | ChaptersUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly tell: (held: AppRepositoryPullRequestHeld<PullRequestChaptersAnswer>) => void;
  readonly refusals?: PullRequestRefusals | undefined;
}

const KEPT_CHAPTERS = 20;

function keptChapters(
  store: HeldKeptStore,
): HeldKept<RepositoryPullRequestKey, PullRequestChaptersAnswer> {
  return keptHeld(store, {
    read: KEPT_PULL_REQUEST_READ.CHAPTERS,
    version: 1,
    entries: KEPT_CHAPTERS,
    keyOf: keptKeyOf,
    schema: pullRequestChaptersAnswerSchema,
    keptOf: (answer: PullRequestChaptersAnswer) => answer,
    rowsOf: (answer): PullRequestChaptersAnswer => answer,
  });
}

function followChapters(
  dependencies: ChaptersFollowDependencies,
  key: RepositoryPullRequestKey,
  answers: HeldAnswers<PullRequestChaptersAnswer>,
): Effect.Effect<void> {
  const userId = dependencies.accountId();
  const stands = () => dependencies.gate() && dependencies.accountId() === userId;
  let rows: readonly unknown[] | undefined;
  let generator: ChaptersGenerator | undefined;
  let denial: FailureFacts | undefined;

  const draw = () => {
    if (rows === undefined || generator === undefined) return;
    const drawn = pullRequestChaptersOfLive(rows, key.number, generator);
    const refusal = dependencies.refusals?.refusal(key);

    if (refusal !== undefined) answers.refused(refusedFacts(refusal, undefined));
    else if ("failure" in drawn) answers.unanswered();
    else answers.answered(drawn);
  };

  return pushLive({
    seal: (poll, after) =>
      dependencies.gate() && userId !== undefined
        ? dependencies.seal(key, poll, userId, after).pipe(
            Effect.tap((sealed) => {
              const denied = deniedFailure(sealed);
              denial = denied === undefined ? undefined : refusedFacts(denied, undefined);

              return denied === undefined || dependencies.refusals === undefined
                ? Effect.void
                : dependencies.refusals.refuse(key, denied);
            }),
            Effect.map((sealed) => {
              if ("failure" in sealed) {
                if (denial !== undefined) answers.refused(denial);

                return pushedFailure(sealed, stands());
              }

              if (generator === undefined || !sameGenerator(sealed, generator)) {
                generator = sealed;
                draw();
              }

              return sealed;
            }),
          )
        : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
    rows: REPOSITORY_PULL_REQUEST_CHAPTERS_READ.rows,
    decode: (parts) => Option.some(parts.chapters),
    publish: (chapters, cause) =>
      Effect.sync(() => {
        if (chapters === undefined) {
          return denial === undefined ? answers.unanswered(cause) : answers.refused(denial);
        }

        rows = chapters;
        draw();
      }),
  });
}

export function heldRepositoryChapters(
  dependencies: ChaptersFollowDependencies,
): Effect.Effect<HeldSlice<RepositoryPullRequestKey>, never, Scope.Scope> {
  return Effect.map(
    heldSlice<typeof LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS, RepositoryPullRequestKey>({
      empty: NO_KEYS_HELD,
      path: (key) => [key.workspaceId, key.repository, String(key.number)],
      gate: dependencies.gate,
      follow: (key, answers) => followChapters(dependencies, key, answers),
      tell: dependencies.tell,
      kept:
        dependencies.refusals?.store === undefined
          ? NOT_STORED
          : keptChapters(dependencies.refusals.store),
    }),
    (slice) => {
      dependencies.refusals?.heard((key) => Effect.sync(() => slice.unserve(key)));

      return {
        ...slice,
        retry: (key: RepositoryPullRequestKey) =>
          Effect.andThen(
            Effect.sync(() => dependencies.refusals?.asked(key)),
            slice.retry(key),
          ),
      };
    },
  );
}
