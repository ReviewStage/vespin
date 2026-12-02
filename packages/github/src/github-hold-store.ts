import { Context, type Effect, Schema } from "effect";
import type { GitHubRateScope } from "./github-identity.js";

export interface GitHubHold {
  readonly heldUntil: Date;
  readonly strikes: number;
}

export class GitHubHoldStoreFailure extends Schema.TaggedError<GitHubHoldStoreFailure>()(
  "GitHubHoldStoreFailure",
  { cause: Schema.Defect() },
) {}

export class GitHubHoldStore extends Context.Service<
  GitHubHoldStore,
  {
    readonly read: (
      scope: GitHubRateScope,
    ) => Effect.Effect<GitHubHold | undefined, GitHubHoldStoreFailure>;
    readonly hold: (
      scope: GitHubRateScope,
      now: Date,
      waits: readonly [number, ...number[]],
      forgottenBefore: Date,
    ) => Effect.Effect<GitHubHold, GitHubHoldStoreFailure>;
    readonly lift: (
      scope: GitHubRateScope,
      now: Date,
    ) => Effect.Effect<void, GitHubHoldStoreFailure>;
  }
>()("@repo/github/GitHubHoldStore") {}
