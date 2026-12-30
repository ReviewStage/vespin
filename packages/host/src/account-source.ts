import type { AccountProvider, AccountSnapshot } from "@repo/credentials/snapshot";
import type { AccountToken, CallCredential } from "@repo/features";
import { Data, type Effect, type Scope, type Stream } from "effect";
import type { RunMode } from "./run-mode.js";
import type { SecretCipher, SettingsStore, TokenVault } from "./settings-store.js";

export class DeletionSessionExpired extends Data.TaggedError("DeletionSessionExpired")<{
  readonly message: string;
}> {}

export interface AccountSourceHost {
  readonly store: Pick<
    SettingsStore,
    | "readAccount"
    | "accountToRevoke"
    | "setAccount"
    | "clearAccount"
    | "accountSnapshot"
    | "settleSessionAccount"
  >;
  readonly accountBaseUrl: string;
  readonly hostedServiceBaseUrl: string;
  readonly runMode: RunMode;
  readonly report: (message: string) => void;
  readonly openExternal: (url: string) => Promise<void>;
  readonly startCapabilities: Effect.Effect<void>;
  readonly stopCapabilities: Effect.Effect<void>;
  readonly closeKept: Effect.Effect<void>;
}

export interface AccountSession {
  readonly snapshot: () => AccountSnapshot;
  readonly tokensOpened: () => boolean;
  readonly changes: Effect.Effect<Stream.Stream<AccountSnapshot>, never, Scope.Scope>;
  readonly initialize: Effect.Effect<AccountSnapshot>;
  readonly returnedFromSignIn?: Effect.Effect<boolean> | undefined;
  readonly beginSignIn: (provider: AccountProvider) => Effect.Effect<AccountSnapshot, Error>;
  readonly signInAgain: (provider: AccountProvider) => Effect.Effect<boolean, Error>;
  readonly cancelSignIn: () => void;
  readonly signOut: () => Effect.Effect<AccountSnapshot, Error>;
  readonly deleteEverywhere: () => Effect.Effect<AccountSnapshot, Error>;
  readonly refreshOnce: () => Effect.Effect<void>;
  readonly confirmAccount?: (() => Effect.Effect<void>) | undefined;
  readonly token: AccountToken;
  readonly credential: CallCredential;
  readonly sessionCredential: CallCredential;
}

export interface AccountSourceSeam {
  readonly tokenCipher: SecretCipher | undefined;
  readonly tokenVault?: TokenVault | undefined;
  readonly open: (host: AccountSourceHost) => Effect.Effect<AccountSession, never, Scope.Scope>;
}
