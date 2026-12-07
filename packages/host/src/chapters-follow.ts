import { refusedFacts } from "@repo/features/failure-facts";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  type ChaptersGenerator,
  type PullRequestChaptersLiveAnswer,
  pullRequestChaptersOfLive,
  sameGenerator,
} from "@repo/features/pull-request-chapters-live";
import {
  type PullRequestChaptersAnswer,
  pullRequestChaptersAnswerSchema,
} from "@repo/features/pull-request-chapters-wire";
import { REPOSITORY_PULL_REQUEST_CALL_FAILURE } from "@repo/features/pull-request-view";
import { Effect, Option, type Scope } from "effect";
import { type AppRepositoryPullRequestHeld, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import { pushedFailure, pushLive } from "./live-push.js";
import {
  isDenied,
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

const CHAPTERS_DENIED = refusedFacts(REPOSITORY_PULL_REQUEST_CALL_FAILURE.NOT_FOUND, undefined);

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

  const draw = () => {
    if (rows === undefined || generator === undefined) return;
    const drawn = pullRequestChaptersOfLive(rows, key.number, generator);

    if (dependencies.refusals?.refused(key) === true) answers.refused(CHAPTERS_DENIED);
    else if ("failure" in drawn) answers.unanswered();
    else answers.answered(drawn);
  };

  return pushLive({
    seal: (poll, after) =>
      dependencies.gate() && userId !== undefined
        ? dependencies.seal(key, poll, userId, after).pipe(
            Effect.tap((sealed) =>
              dependencies.refusals !== undefined && "failure" in sealed && isDenied(sealed)
                ? dependencies.refusals.refuse(key)
                : Effect.void,
            ),
            Effect.map((sealed) => {
              if ("failure" in sealed) {
                if (isDenied(sealed)) answers.refused(refusedFacts(sealed.failure, undefined));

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
    decode: (parts) => Option.some(parts.chapters),
    publish: (chapters) =>
      Effect.sync(() => {
        if (chapters === undefined) return answers.unanswered();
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
