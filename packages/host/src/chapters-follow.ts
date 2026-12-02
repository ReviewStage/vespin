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
import { Effect, Option, type Scope } from "effect";
import { type AppRepositoryPullRequestHeld, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import { pushedFailure, pushLive } from "./live-push.js";
import { isDenied, keptKeyOf, type RepositoryPullRequestKey } from "./pull-request-parts.js";

/**
 * chapters-follow.ts -- each pull request's chapters the windows hold, by its repository and number, followed over the service's held poll and told whole on their app-state slice.
 *
 * A Pull request tab holds its pull request's chapters by the workspace
 * whose installation reaches its repository, the repository, and the
 * number, and the host follows them on the service's read of them by
 * repository while any window holds them and a while after (`heldSlice`),
 * so another member's claim, finish, or failure draws on every open view
 * within the service's coalesce window, with no Refresh. The service
 * answers whether the reader can generate chapters, and on what, beside the
 * rows on every answer, since it comes from the reader's own keys, which no
 * statement reads, so the follow draws it anew from each answer rather than
 * only the first. Their last answer is kept on the account's disk across
 * a launch (`held-kept.ts`), so a tab opened after one draws them at once.
 */

/** A read the service did not answer, as the client and the gate tell it. */
interface ChaptersUnanswered {
  readonly failure: string;
}

export interface ChaptersFollowDependencies {
  /** The read of `key` sealed for `userId`, its rows inline at the poll address where it polls, held past `after` where it names one. */
  readonly seal: (
    key: RepositoryPullRequestKey,
    poll: boolean,
    userId: string,
    after?: string,
  ) => Effect.Effect<PullRequestChaptersLiveAnswer | ChaptersUnanswered>;
  /** The account signed in, which every seal names; none while nobody is. */
  readonly accountId: () => string | undefined;
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  readonly tell: (held: AppRepositoryPullRequestHeld<PullRequestChaptersAnswer>) => void;
  /** Where the account keeps its held reads' last answers across a launch (`LocalCopy.held`); none keeps nothing past the session. */
  readonly held?: HeldKeptStore | undefined;
}

/** The chapters of a pull request the reader may not read, as no pull request. */
const NO_PULL_REQUEST: PullRequestChaptersAnswer = { pullRequest: null };

/** How many pull requests' chapters are kept across a launch, those opened most recently. */
const KEPT_CHAPTERS = 20;

/** Each pull request's chapters kept in `store` across a launch, whole, by its workspace, repository, and number. */
function keptChapters(
  store: HeldKeptStore,
): HeldKept<RepositoryPullRequestKey, PullRequestChaptersAnswer> {
  return keptHeld(store, {
    read: "pullRequestChapters",
    version: 1,
    entries: KEPT_CHAPTERS,
    keyOf: keptKeyOf,
    schema: pullRequestChaptersAnswerSchema,
    keptOf: (answer: PullRequestChaptersAnswer) => answer,
    rowsOf: (answer): PullRequestChaptersAnswer => answer,
  });
}

/**
 * Follows `key`'s chapters live until let go, each change told through
 * `answers`: the newest claim as the read answers it, with whether
 * the reader can generate them, and on what, as the latest answer says.
 * Note that an answer whose rows stand carries no rows, so a change to
 * what the reader can generate on is drawn as the answer is sealed, over
 * the rows last taken.
 */
function followChapters(
  dependencies: ChaptersFollowDependencies,
  key: RepositoryPullRequestKey,
  answers: HeldAnswers<PullRequestChaptersAnswer>,
  kept: HeldKept<RepositoryPullRequestKey, PullRequestChaptersAnswer> | undefined,
): Effect.Effect<void> {
  // The account the follow starts for, which every seal names, so one under another's session is refused as signed out.
  const userId = dependencies.accountId();
  /** Whether that account still stands signed in behind an open gate. */
  const stands = () => dependencies.gate() && dependencies.accountId() === userId;
  let rows: readonly unknown[] | undefined;
  let generator: ChaptersGenerator | undefined;

  const draw = () => {
    if (rows === undefined || generator === undefined) return;
    const drawn = pullRequestChaptersOfLive(rows, key.number, generator);

    if ("failure" in drawn) answers.unanswered();
    else answers.answered(drawn);
  };

  return pushLive({
    seal: (poll, after) =>
      dependencies.gate() && userId !== undefined
        ? dependencies.seal(key, poll, userId, after).pipe(
            // Note that a refusal saying the reader may no longer read the pull request is kept at once in place of the chapters read before, so a process ended with the screen open never draws them again.
            Effect.tap((sealed) =>
              kept !== undefined && "failure" in sealed && isDenied(sealed)
                ? kept.keep(key, NO_PULL_REQUEST)
                : Effect.void,
            ),
            Effect.map((sealed) => {
              if ("failure" in sealed) {
                // Note that such a refusal takes the place of the chapters read before on the screen too, as no pull request.
                if (isDenied(sealed)) answers.answered(NO_PULL_REQUEST);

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

/**
 * The held lifetime over every pull request's chapters the windows hold by
 * its repository and number (`heldSlice`), told whole on their slice: each
 * key's read as its follow last told it, kept where a later read does not
 * answer, and failed where it never answered; one the service refused for
 * good, a workspace the
 * account is not a member of, is told failed and followed no longer until
 * every window lets it go and one holds it anew.
 */
export function heldRepositoryChapters(
  dependencies: ChaptersFollowDependencies,
): Effect.Effect<HeldSlice<RepositoryPullRequestKey>, never, Scope.Scope> {
  const kept = dependencies.held === undefined ? undefined : keptChapters(dependencies.held);

  return heldSlice<typeof LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS, RepositoryPullRequestKey>({
    empty: NO_KEYS_HELD,
    path: (key) => [key.workspaceId, key.repository, String(key.number)],
    gate: dependencies.gate,
    follow: (key, answers) => followChapters(dependencies, key, answers, kept),
    tell: dependencies.tell,
    kept,
  });
}
