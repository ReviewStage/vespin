import { Data, type Effect } from "effect";

export class AccountRefreshFailed extends Data.TaggedError("AccountRefreshFailed")<{
  readonly message: string;
}> {}

export class AccountRefreshUnanswered extends Data.TaggedError("AccountRefreshUnanswered")<{
  readonly errorName: string | undefined;
}> {}

export type AccountRefreshFailure = AccountRefreshFailed | AccountRefreshUnanswered;

interface StandingToken {
  readonly accessToken: string;
  readonly expiresAt: number | undefined;
}

export interface AccountToken {
  readAccessToken: () => Effect.Effect<string | undefined>;
  readStanding?: (() => Effect.Effect<StandingToken | undefined>) | undefined;
  refreshAccount: () => Effect.Effect<void, AccountRefreshFailure>;
  readAccountKey?: (() => Effect.Effect<string | undefined>) | undefined;
}

export interface AccountSessionToken {
  readSessionToken: () => Effect.Effect<string | undefined>;
  obtainSession: () => Effect.Effect<void, AccountRefreshFailed>;
}
