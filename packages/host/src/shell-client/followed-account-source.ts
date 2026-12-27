import {
  ACCOUNT_STATUS,
  type AccountSnapshot,
  signedInAccountId,
} from "@repo/credentials/snapshot";
import type { CallCredential } from "@repo/features";
import { Deferred, Effect, FiberHandle, Layer, PubSub, type Scope, Stream } from "effect";
import type { AccountSession, AccountSourceHost } from "../account-source.js";
import { AccountSource } from "../effect/seams.js";
import { SERVICE_CALL_AS, type ServiceCallAs } from "../service-calls.js";
import { signedMark } from "./shell-port.js";

export interface FollowedAccount {
  readonly now: () => AccountSnapshot;
  readonly changes: Stream.Stream<AccountSnapshot>;
}

const SIGNED_OUT: AccountSnapshot = { status: ACCOUNT_STATUS.SIGNED_OUT };

const shellSigns = () => Effect.fail(new Error("The shell signs its account in and out"));

const openFollowedAccount = /* @__PURE__ */ Effect.fnUntraced(function* (
  host: AccountSourceHost,
  shell: FollowedAccount,
): Effect.fn.Return<AccountSession, never, Scope.Scope> {
  const told = yield* PubSub.unbounded<AccountSnapshot>();
  const initialized = yield* Deferred.make<void>();
  const starting = yield* FiberHandle.make<void>();
  let account = shell.now();

  const settleOn = (next: AccountSnapshot) =>
    Effect.suspend(() => {
      account = next;

      return Effect.asVoid(PubSub.publish(told, next));
    });

  const kept = (step: Effect.Effect<unknown, Error>) =>
    Effect.catch(Effect.asVoid(step), (error) =>
      Effect.sync(() => host.report(`The followed account was not kept: ${error.message}`)),
    );

  const settleKept = (next: AccountSnapshot) =>
    next.status === ACCOUNT_STATUS.SIGNED_IN
      ? kept(host.store.settleSessionAccount(next.email))
      : Effect.void;

  const leave = Effect.gen(function* () {
    yield* settleOn(SIGNED_OUT);
    yield* kept(host.store.clearAccount());
    yield* FiberHandle.clear(starting);
    yield* host.stopCapabilities;
  });

  const follow = Effect.fnUntraced(function* (next: AccountSnapshot) {
    const standing = signedInAccountId(account);
    const arriving = signedInAccountId(next);

    if (standing === arriving) {
      if (next !== account) yield* settleOn(next);

      return;
    }

    if (standing !== undefined) yield* leave;
    yield* settleKept(next);
    yield* settleOn(next);

    if (arriving !== undefined) yield* FiberHandle.run(starting, host.startCapabilities);
  });

  yield* Effect.forkScoped(
    Effect.andThen(Deferred.await(initialized), Stream.runForEach(shell.changes, follow)),
  );

  const signedAs = (as: ServiceCallAs): CallCredential => {
    const accountId = Effect.sync(() => signedInAccountId(account));

    return {
      authorization: () =>
        Effect.map(accountId, (id) => (id === undefined ? undefined : signedMark(as, id))),
      holder: () => accountId,
    };
  };

  return {
    snapshot: () => account,
    changes: Effect.map(PubSub.subscribe(told), Stream.fromSubscription),
    initialize: Effect.gen(function* () {
      yield* settleKept(account);
      yield* Deferred.succeed(initialized, undefined);

      return account;
    }),
    beginSignIn: shellSigns,
    signInAgain: shellSigns,
    cancelSignIn: () => undefined,
    signOut: shellSigns,
    deleteEverywhere: shellSigns,
    refreshOnce: () => Effect.void,
    token: {
      readAccessToken: () => Effect.succeed(undefined),
      refreshAccount: () => Effect.void,
      readAccountKey: () =>
        Effect.sync(() =>
          account.status === ACCOUNT_STATUS.SIGNED_IN ? account.email : undefined,
        ),
    },
    credential: signedAs(SERVICE_CALL_AS.ACCOUNT),
    sessionCredential: signedAs(SERVICE_CALL_AS.SESSION),
  };
});

export const followedAccountSourceLayer = (shell: FollowedAccount): Layer.Layer<AccountSource> =>
  Layer.succeed(AccountSource, {
    tokenCipher: undefined,
    open: (host) => openFollowedAccount(host, shell),
  });
