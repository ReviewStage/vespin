import { hostedOperations } from "@repo/features/contract";
import {
  NO_CHAPTERS,
  type PullRequestChaptersAnswer,
} from "@repo/features/pull-request-chapters-wire";
import { Effect } from "effect";
import { pullRequestNumberOf } from "../agents/asked-pull-request.js";
import type { UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";

export interface PullRequestChaptersProcedureSeams {
  resolveUserId: UserIdResolver;
}

const noChapters = (number: number | undefined): PullRequestChaptersAnswer => ({
  pullRequest: number === undefined ? null : { number, generatable: false, chapters: NO_CHAPTERS },
});

export function pullRequestChaptersProcedures(seams: PullRequestChaptersProcedureSeams) {
  const signedIn = hosted.pullRequestChapters.use(accountMiddleware(seams.resolveUserId));

  return signedIn.router({
    read: handle(hostedOperations["pullRequestChapters.read"], function* ({ input }) {
      return noChapters(yield* pullRequestNumberOf(input.number));
    }),

    generate: handle(hostedOperations["pullRequestChapters.generate"], function* ({ input }) {
      return noChapters(yield* pullRequestNumberOf(input.query?.number));
    }),

    repositoryRead: handle(
      hostedOperations["pullRequestChapters.repositoryRead"],
      function* ({ input }) {
        return yield* Effect.succeed(noChapters(input.number));
      },
    ),

    repositoryGenerate: handle(
      hostedOperations["pullRequestChapters.repositoryGenerate"],
      function* ({ input }) {
        return yield* Effect.succeed(noChapters(input.query.number));
      },
    ),
  });
}
