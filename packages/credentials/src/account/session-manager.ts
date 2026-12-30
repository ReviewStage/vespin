import { desktopSessionPageUrl } from "@repo/features/desktop-session-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { SIGN_IN_FAILURE, type SignInFailure } from "@repo/features/words";
import { singleFlightEffect } from "@repo/runtime/effect";
import {
  Cause,
  Clock,
  Data,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Predicate,
  PubSub,
  Result,
  type Scope,
  Stream,
} from "effect";
import {
  LOOPBACK_CONSENT_CANCELED,
  type LoopbackConsent,
  type LoopbackConsentOutcome,
  type LoopbackExchange,
  type OpenConsent,
} from "../consent.js";
import { LOOPBACK_CONNECTION_SOURCE, type LoopbackConnectionSource } from "../loopback-page.js";
import {
  ACCOUNT_FAILURE_ACTION,
  type AccountClient,
  type AccountClientFailure,
  type AccountIdentity,
  type AccountTokens,
  accessTokenNeedsRefresh,
  accountFailureAction,
  accountNotFound,
  deletionNeedsNewSession,
  deletionSessionRefused,
  grantUnanswered,
  type StoredAccount,
  withIssuedAccountTokens,
} from "./client.js";
import { ACCOUNT_LIFECYCLE, type AccountLifecycle, moveAccountLifecycle } from "./lifecycle.js";
import { ACCOUNT_STATUS, type AccountProvider, type AccountSnapshot } from "./snapshot.js";

const OTHER_ACCOUNT = `That sign-in is a different ${PRODUCT_NAME} account.`;

const GRANT_RESEND_WINDOW = Duration.seconds(45);

const GRANT_RESEND_FIRST_WAIT = Duration.seconds(1);

const GRANT_NEEDS_HELD = Duration.seconds(20);

const OTHER_BROWSER_ACCOUNT = `That browser is signed in to a different ${PRODUCT_NAME} account.`;

const CALLBACK_PATH = "/callback";

const SESSION_CALLBACK_PATH = "/session";

const SIGN_IN_PAGES = {
  granted: {
    title: `Signed in to ${PRODUCT_NAME}`,
    body: `You can close this tab and return to ${PRODUCT_NAME}.`,
  },
  notGranted: {
    title: "Sign-in was not completed",
    body: `Return to ${PRODUCT_NAME} and try again.`,
  },
} as const;

const SESSION_PAGES = {
  granted: SIGN_IN_PAGES.granted,
  notGranted: {
    title: "Workspace access was not completed",
    body: `You're signed in to ${PRODUCT_NAME}. To manage a workspace's members, return to ${PRODUCT_NAME} and try again.`,
  },
} as const;

function connectionSource(provider: AccountProvider): LoopbackConnectionSource | undefined {
  if (provider === LOOPBACK_CONNECTION_SOURCE.GOOGLE) return LOOPBACK_CONNECTION_SOURCE.GOOGLE;

  if (provider === LOOPBACK_CONNECTION_SOURCE.GITHUB) return LOOPBACK_CONNECTION_SOURCE.GITHUB;

  return undefined;
}

interface WaitingPresses {
  withdrawn: boolean;
}

type SessionLifecycle = AccountLifecycle<{
  [ACCOUNT_LIFECYCLE.IDLE]: Record<never, never>;
  [ACCOUNT_LIFECYCLE.SIGNING_IN]: {
    readonly fiber: Fiber.Fiber<AccountSnapshot, SignInFailed>;
    readonly cancel: () => void;
  };
  [ACCOUNT_LIFECYCLE.SIGNING_IN_AGAIN]: {
    readonly provider: AccountProvider;
    readonly fiber: Fiber.Fiber<boolean, SignInFailed>;
    readonly cancel: () => void;
  };
  [ACCOUNT_LIFECYCLE.SIGNING_OUT]: {
    readonly fiber: Fiber.Fiber<AccountSnapshot>;
    readonly presses: WaitingPresses;
  };
}>;

const IDLE: SessionLifecycle = { kind: ACCOUNT_LIFECYCLE.IDLE };

export interface AccountWrite {
  readonly renewal: boolean;
}

const RENEWAL_WRITE: AccountWrite = { renewal: true };

interface AccountSessionStore {
  readAccount(): Effect.Effect<StoredAccount | undefined>;
  setAccount(account: StoredAccount, write?: AccountWrite): Effect.Effect<AccountSnapshot>;
  clearAccount(): Effect.Effect<AccountSnapshot>;
  accountToRevoke(): Effect.Effect<Effect.Effect<StoredAccount | undefined>>;
}

class SignInCanceled extends Data.TaggedError("SignInCanceled") {}

class GrantOutlivesHold extends Data.TaggedError("GrantOutlivesHold") {}

function unheld<A, E>(
  use: (timeLeft: Effect.Effect<Duration.Duration>) => Effect.Effect<A, E>,
): Effect.Effect<A, E> {
  return use(Effect.succeed(Duration.infinity));
}

export const RENEWAL_REFUSED =
  "Session renewal failed: the service refused it, so the account was signed out.";

export class SignInFailed extends Data.TaggedError("SignInFailed")<{
  readonly failure: SignInFailure;
  readonly message: string;
}> {}

function signInFailed(outcome: {
  reason: string;
  failure?: SignInFailure | undefined;
}): SignInFailed {
  return new SignInFailed({
    failure: outcome.failure ?? SIGN_IN_FAILURE.UNFINISHED,
    message: outcome.reason,
  });
}

export class NoStoredAccount extends Data.TaggedError("NoStoredAccount")<{
  readonly message: string;
}> {}

export class DeletionUnconfirmed extends Data.TaggedError("DeletionUnconfirmed")<{
  readonly message: string;
}> {}

const ACCOUNT_STANDING = {
  STANDS: "stands",
  GONE: "gone",
  UNKNOWN: "unknown",
} as const;

type AccountStanding = (typeof ACCOUNT_STANDING)[keyof typeof ACCOUNT_STANDING];

function sentAgainAfter(
  failure: AccountClientFailure | GrantOutlivesHold,
  resend: boolean,
): boolean {
  if (Predicate.isTagged(failure, "GrantOutlivesHold")) return false;

  return (
    grantUnanswered(failure) ||
    (resend && accountFailureAction(failure) === ACCOUNT_FAILURE_ACTION.SIGN_OUT)
  );
}

function reportingFailure<A, E>(
  effect: Effect.Effect<A, E>,
  what: string,
  report: (line: string) => void,
): Effect.Effect<void> {
  return Effect.catchCause(effect, (cause) =>
    Cause.hasInterruptsOnly(cause)
      ? Effect.interrupt
      : Effect.sync(() => {
          report(`${what}: ${Cause.pretty(cause)}`);
        }),
  ).pipe(Effect.asVoid);
}

export interface AccountRenewalWindow {
  readonly open: () => boolean;
  readonly whileFinishing: <A, E>(
    use: (timeLeft: Effect.Effect<Duration.Duration>) => Effect.Effect<A, E>,
  ) => Effect.Effect<A, E>;
}

interface AccountSessionManagerOptions {
  client: AccountClient;
  store: AccountSessionStore;
  hostedServiceBaseUrl: string;
  requiresAccount: boolean;
  openExternal: (url: string) => Promise<void>;
  openConsent: OpenConsent;
  report: (line: string) => void;
  startCapabilities: Effect.Effect<void>;
  stopCapabilities: Effect.Effect<void>;
  closeKept?: Effect.Effect<void>;
  renewalWindow?: AccountRenewalWindow;
}

export class AccountSessionManager {
  static make(options: AccountSessionManagerOptions): Effect.Effect<AccountSessionManager> {
    return Effect.map(
      PubSub.unbounded<AccountSnapshot>(),
      (changesPubSub) => new AccountSessionManager(options, changesPubSub),
    );
  }

  readonly #options: AccountSessionManagerOptions;
  readonly refreshOnce: () => Effect.Effect<void>;
  readonly renewOnce: () => Effect.Effect<void>;
  readonly #changesPubSub: PubSub.PubSub<AccountSnapshot>;
  readonly changes: Effect.Effect<Stream.Stream<AccountSnapshot>, never, Scope.Scope>;
  #account: AccountSnapshot = { status: ACCOUNT_STATUS.SIGNED_OUT };
  #generation = 0;
  #unopened = false;
  #left: Deferred.Deferred<void> | undefined;
  #unanswered: { readonly refreshToken: string; readonly deadline: number } | undefined;
  #lifecycle: SessionLifecycle = IDLE;
  #session:
    | {
        readonly fiber: Fiber.Fiber<LoopbackConsentOutcome<AccountSnapshot>>;
        readonly cancel: () => void;
      }
    | undefined;

  private constructor(
    options: AccountSessionManagerOptions,
    changesPubSub: PubSub.PubSub<AccountSnapshot>,
  ) {
    this.#options = options;
    this.#changesPubSub = changesPubSub;
    this.changes = PubSub.subscribe(this.#changesPubSub).pipe(Effect.map(Stream.fromSubscription));
    this.refreshOnce = singleFlightEffect(() => this.refresh());
    this.renewOnce = singleFlightEffect(() => this.#renew());
  }

  #publishChange(): Effect.Effect<void> {
    return PubSub.publish(this.#changesPubSub, this.#account).pipe(Effect.asVoid);
  }

  get snapshot(): AccountSnapshot {
    return this.#account;
  }

  get tokensOpened(): boolean {
    return !this.#unopened;
  }

  initialize(account: AccountSnapshot): void {
    this.#account = account;
    this.#unopened =
      this.#options.closeKept !== undefined && account.status === ACCOUNT_STATUS.SIGNED_IN;
  }

  readOpened<E>(
    read: Effect.Effect<StoredAccount | undefined, E>,
  ): Effect.Effect<StoredAccount | undefined, E> {
    return Effect.gen({ self: this }, function* () {
      const stored = yield* read;

      if (this.#unopened) yield* this.#settleOpening(stored !== undefined);

      if (this.#left === undefined) return stored;
      yield* Deferred.await(this.#left);

      return undefined;
    });
  }

  #readStored(): Effect.Effect<StoredAccount | undefined> {
    return this.readOpened(this.#options.store.readAccount());
  }

  #settleOpening(opened: boolean): Effect.Effect<void> {
    return Effect.suspend(() => {
      this.#unopened = false;

      if (opened) return Effect.void;
      const { closeKept = Effect.void, stopCapabilities } = this.#options;
      const generation = this.#generation;
      const left = Deferred.makeUnsafe<void>();
      this.#left = left;

      const leaving = Effect.gen({ self: this }, function* () {
        yield* Deferred.into(closeKept, left);

        if (!this.#isCurrent(generation)) return;
        this.#generation += 1;
        this.#account = { status: ACCOUNT_STATUS.SIGNED_OUT, unopened: true };
        yield* stopCapabilities;
        yield* this.#publishChange();
      });

      return Effect.asVoid(Effect.forkDetach(leaving));
    }).pipe(Effect.uninterruptible);
  }

  cancelSignIn(): void {
    const standing = this.#lifecycle;

    if (standing.kind === ACCOUNT_LIFECYCLE.SIGNING_OUT) {
      standing.presses.withdrawn = true;
      this.#move({ ...standing, presses: { withdrawn: false } });

      return;
    }

    if (standing.kind !== ACCOUNT_LIFECYCLE.IDLE) standing.cancel();
  }

  #move(next: SessionLifecycle): void {
    this.#lifecycle = moveAccountLifecycle(this.#lifecycle, next);
  }

  #endTrip(): void {
    const standing = this.#lifecycle;

    if (
      standing.kind !== ACCOUNT_LIFECYCLE.SIGNING_IN &&
      standing.kind !== ACCOUNT_LIFECYCLE.SIGNING_IN_AGAIN
    ) {
      return;
    }

    this.#move(IDLE);
    standing.cancel();
  }

  #settling<A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A, E> {
    return Effect.ensuring(
      effect,
      Effect.withFiber((fiber) =>
        Effect.sync(() => {
          const standing = this.#lifecycle;

          if (standing.kind !== ACCOUNT_LIFECYCLE.IDLE && standing.fiber === fiber) {
            this.#move(IDLE);
          }
        }),
      ),
    );
  }

  signOut(options: { revokeRemote?: boolean } = {}): Effect.Effect<AccountSnapshot> {
    return Effect.gen({ self: this }, function* () {
      const opened = yield* Effect.uninterruptible(this.#clearAccount());

      if (!options.revokeRemote) return this.#account;
      const stored = yield* opened;

      if (stored?.refreshToken) {
        yield* reportingFailure(
          this.#options.client.revoke(stored.refreshToken),
          "Account token revocation failed",
          this.#options.report,
        );
      }

      if (stored?.sessionToken) {
        yield* reportingFailure(
          this.#options.client.endSession(stored.sessionToken),
          "Account session sign-out failed",
          this.#options.report,
        );
      }

      return this.#account;
    });
  }

  #clearAccount(): Effect.Effect<Effect.Effect<StoredAccount | undefined>> {
    return Effect.gen({ self: this }, function* () {
      this.#generation += 1;
      this.#unopened = false;
      this.#endTrip();
      this.#session?.cancel();
      this.#account = { status: ACCOUNT_STATUS.SIGNED_OUT };
      yield* this.#publishChange();
      const opened = yield* this.#options.store.accountToRevoke();

      const [cleared] = yield* Effect.all(
        [this.#options.store.clearAccount(), this.#options.stopCapabilities],
        { concurrency: 2 },
      );

      this.#account = cleared;
      yield* this.#publishChange();

      return opened;
    });
  }

  deleteEverywhere(): Effect.Effect<
    AccountSnapshot,
    NoStoredAccount | DeletionUnconfirmed | AccountClientFailure
  > {
    return Effect.gen({ self: this }, function* () {
      const generation = this.#generation;

      const stillHeld = Effect.suspend(() =>
        this.#isCurrent(generation)
          ? Effect.void
          : Effect.fail(
              new DeletionUnconfirmed({
                message: "The account this Mac holds changed while it was being deleted",
              }),
            ),
      );

      const stored = yield* this.#readStored();

      if (!stored) {
        return yield* Effect.fail(
          new NoStoredAccount({ message: "No stored account credential to delete with" }),
        );
      }

      yield* stillHeld;
      const held = stored.sessionToken ?? (yield* this.#freshSession());
      yield* stillHeld;
      const deleted = yield* Effect.result(this.#deleteHosted(held));

      if (Result.isFailure(deleted)) {
        if (deletionSessionRefused(deleted.failure)) {
          const standing = yield* this.#accountStanding(stored, generation);

          if (standing === ACCOUNT_STANDING.GONE) return yield* this.signOut();

          if (standing === ACCOUNT_STANDING.UNKNOWN) {
            return yield* new DeletionUnconfirmed({
              message:
                "The service no longer takes this Mac's session, and the account could not be looked for",
            });
          }
        } else if (!deletionNeedsNewSession(deleted.failure)) {
          return yield* Effect.fail(deleted.failure);
        }

        yield* stillHeld;
        const fresh = yield* this.#freshSession();
        yield* stillHeld;
        yield* this.#deleteHosted(fresh);
      }

      return yield* this.signOut();
    });
  }

  refresh(): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const stored = yield* this.#readStored();

      if (!stored || !this.#options.requiresAccount) return;
      const generation = this.#generation;

      const identity = yield* Effect.result(
        this.#options.client.userInfo(stored.accessToken, stored.provider),
      );

      if (Result.isSuccess(identity)) {
        if (sameIdentity(stored, identity.success)) return;
        const current = yield* this.#readStored();

        if (current?.refreshToken !== stored.refreshToken) return;

        if (!(yield* this.#storeCurrent(generation, mergedIdentity(stored, identity.success))))
          return;
        yield* this.#publishChange();

        return;
      }

      if (!accessTokenNeedsRefresh(identity.failure)) return;
      yield* this.renewOnce();
      const standing = this.#lifecycle;

      if (standing.kind === ACCOUNT_LIFECYCLE.SIGNING_OUT) yield* Fiber.await(standing.fiber);
    });
  }

  #renew(): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const generation = this.#generation;
      const stored = yield* this.#readStored();

      if (!stored || !this.#options.requiresAccount || !this.#isCurrent(generation)) return;
      const window = this.#options.renewalWindow;

      if (window !== undefined && !window.open()) return;
      const finishing = window?.whileFinishing ?? unheld;

      const granted = yield* finishing((timeLeft) =>
        Effect.gen({ self: this }, function* () {
          const renewed = yield* Effect.result(this.#grant(stored.refreshToken, timeLeft));

          if (Result.isFailure(renewed)) return { failure: renewed.failure };
          const account = { ...stored, ...renewed.success };

          return { account, kept: yield* this.#storeCurrent(generation, account, RENEWAL_WRITE) };
        }),
      );

      if ("failure" in granted) {
        const failure = granted.failure;

        if (Predicate.isTagged(failure, "GrantOutlivesHold")) return;

        if (accountFailureAction(failure) === ACCOUNT_FAILURE_ACTION.SIGN_OUT) {
          this.#options.report(RENEWAL_REFUSED);
          yield* this.#signOutRefused(generation);
        }

        return;
      }

      const renewedAccount = granted.account;

      if (!granted.kept) return;

      const next = yield* Effect.result(
        this.#options.client.userInfo(renewedAccount.accessToken, stored.provider),
      );

      if (Result.isSuccess(next)) {
        if (sameIdentity(renewedAccount, next.success)) return;

        if (!(yield* this.#storeCurrent(generation, mergedIdentity(renewedAccount, next.success))))
          return;
        yield* this.#publishChange();

        return;
      }

      if (accessTokenNeedsRefresh(next.failure)) {
        yield* this.#signOutRefused(generation);

        return;
      }

      yield* reportingFailure(
        Effect.fail(next.failure),
        "Renewed account identity read failed",
        this.#options.report,
      );
    });
  }

  #grant(
    refreshToken: string,
    timeLeft: Effect.Effect<Duration.Duration>,
  ): Effect.Effect<AccountTokens, AccountClientFailure | GrantOutlivesHold> {
    return Effect.gen({ self: this }, function* () {
      const held = this.#unanswered?.refreshToken === refreshToken ? this.#unanswered : undefined;
      let lost = held !== undefined;

      const deadline =
        held?.deadline ?? (yield* Clock.currentTimeMillis) + Duration.toMillis(GRANT_RESEND_WINDOW);

      const send = Effect.gen({ self: this }, function* () {
        if (Duration.isLessThan(yield* timeLeft, GRANT_NEEDS_HELD)) {
          return yield* new GrantOutlivesHold();
        }

        return yield* this.#options.client.refresh(refreshToken);
      });

      let sent = yield* Effect.result(send);
      let wait = GRANT_RESEND_FIRST_WAIT;

      const settle = () => {
        const failure = Result.isFailure(sent) ? sent.failure : undefined;

        const unanswered =
          failure !== undefined &&
          (Predicate.isTagged(failure, "GrantOutlivesHold") ? lost : grantUnanswered(failure));

        this.#unanswered = unanswered ? { refreshToken, deadline } : undefined;

        return Effect.fromResult(sent);
      };

      if (Result.isFailure(sent) && !sentAgainAfter(sent.failure, lost)) return yield* settle();

      while (Result.isFailure(sent)) {
        lost = true;

        if ((yield* Clock.currentTimeMillis) + Duration.toMillis(wait) >= deadline) break;
        yield* Effect.sleep(wait);

        if ((yield* Clock.currentTimeMillis) >= deadline) break;
        sent = yield* Effect.result(send);
        wait = Duration.times(wait, 2);

        if (Result.isFailure(sent) && !sentAgainAfter(sent.failure, true)) break;
      }

      return yield* settle();
    });
  }

  #signOutRefused(generation: number): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      if (!this.#isCurrent(generation) || this.#lifecycle.kind === ACCOUNT_LIFECYCLE.SIGNING_OUT) {
        return;
      }

      this.#endTrip();
      const fiber = yield* Effect.forkDetach(this.#settling(this.signOut()));
      this.#move({ kind: ACCOUNT_LIFECYCLE.SIGNING_OUT, fiber, presses: { withdrawn: false } });
    });
  }

  beginSignIn(provider: AccountProvider): Effect.Effect<AccountSnapshot, SignInFailed> {
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen({ self: this }, function* () {
        const standing = this.#lifecycle;

        if (standing.kind === ACCOUNT_LIFECYCLE.SIGNING_OUT) {
          const presses = standing.presses;
          yield* restore(Fiber.await(standing.fiber));

          if (presses.withdrawn) return this.#account;

          return yield* restore(this.beginSignIn(provider));
        }

        if (this.#account.status === ACCOUNT_STATUS.SIGNED_IN) return this.#account;

        if (standing.kind === ACCOUNT_LIFECYCLE.SIGNING_IN) {
          return yield* restore(Fiber.join(standing.fiber));
        }

        this.#endTrip();
        this.#account = { status: ACCOUNT_STATUS.SIGNING_IN };
        const generation = ++this.#generation;
        yield* this.#publishChange();
        const consent = this.#consent(provider, generation);
        const fiber = yield* Effect.forkDetach(this.#settling(this.#trip(consent, generation)));
        this.#move({ kind: ACCOUNT_LIFECYCLE.SIGNING_IN, fiber, cancel: () => consent.cancel() });

        return yield* restore(Fiber.join(fiber));
      }),
    );
  }

  signInAgain(provider: AccountProvider): Effect.Effect<boolean, SignInFailed> {
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen({ self: this }, function* () {
        const standing = this.#lifecycle;

        if (
          standing.kind === ACCOUNT_LIFECYCLE.SIGNING_OUT ||
          this.#account.status !== ACCOUNT_STATUS.SIGNED_IN
        ) {
          const account = yield* restore(this.beginSignIn(provider));

          return account.status === ACCOUNT_STATUS.SIGNED_IN;
        }

        if (standing.kind === ACCOUNT_LIFECYCLE.SIGNING_IN_AGAIN) {
          if (standing.provider !== provider) return false;

          return yield* restore(Fiber.join(standing.fiber));
        }

        if (standing.kind === ACCOUNT_LIFECYCLE.SIGNING_IN) {
          yield* restore(Fiber.await(standing.fiber));

          return yield* restore(this.signInAgain(provider));
        }

        const consent = this.#consent(provider, this.#generation, { again: true });
        const fiber = yield* Effect.forkDetach(this.#settling(this.#tripAgain(consent)));
        this.#move({
          kind: ACCOUNT_LIFECYCLE.SIGNING_IN_AGAIN,
          provider,
          fiber,
          cancel: () => consent.cancel(),
        });

        return yield* restore(Fiber.join(fiber));
      }),
    );
  }

  #tripAgain(consent: LoopbackConsent<AccountSnapshot>): Effect.Effect<boolean, SignInFailed> {
    return Effect.gen(function* () {
      const outcome = yield* Effect.scoped(consent.signInEffect());

      if (!("reason" in outcome)) return true;

      if (outcome.reason === LOOPBACK_CONSENT_CANCELED) return false;

      return yield* Effect.fail(signInFailed(outcome));
    });
  }

  #trip(
    consent: LoopbackConsent<AccountSnapshot>,
    generation: number,
  ): Effect.Effect<AccountSnapshot, SignInFailed> {
    return Effect.gen({ self: this }, function* () {
      const outcome = yield* Effect.scoped(consent.signInEffect());

      if (!("reason" in outcome)) {
        yield* this.#publishChange();

        return this.#account;
      }

      if (this.#isCurrent(generation)) yield* this.signOut();

      if (outcome.reason === LOOPBACK_CONSENT_CANCELED) return this.#account;

      return yield* Effect.fail(signInFailed(outcome));
    });
  }

  obtainSession(): Effect.Effect<boolean, SignInFailed> {
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen({ self: this }, function* () {
        if (this.#account.status !== ACCOUNT_STATUS.SIGNED_IN) return false;

        const fiber =
          this.#session?.fiber ??
          (yield* this.#startSession(this.#generation, (url) => this.#options.openExternal(url)));

        const outcome = yield* restore(Fiber.join(fiber));

        if (!("reason" in outcome)) return true;

        if (outcome.reason === LOOPBACK_CONSENT_CANCELED) return false;

        return yield* Effect.fail(signInFailed(outcome));
      }),
    );
  }

  #continueToSession(): Effect.Effect<string | undefined> {
    return Effect.gen({ self: this }, function* () {
      const stored = yield* this.#readStored();

      if (!stored || stored.sessionToken !== undefined || this.#session) return undefined;
      const page = yield* Deferred.make<string | undefined>();

      const settle = (url: string | undefined) => {
        Deferred.doneUnsafe(page, Exit.succeed(url));
      };

      yield* this.#startSession(this.#generation, settle, () => settle(undefined));

      return yield* Deferred.await(page);
    });
  }

  #startSession(
    generation: number,
    openExternal: (url: string) => void | Promise<void>,
    onEnd?: () => void,
  ): Effect.Effect<Fiber.Fiber<LoopbackConsentOutcome<AccountSnapshot>>> {
    return Effect.gen({ self: this }, function* () {
      const consent = this.#sessionConsent(generation, openExternal);
      const cancel = () => consent.cancel();

      const fiber = yield* Effect.forkDetach(
        Effect.scoped(consent.signInEffect()).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              if (this.#session?.cancel === cancel) this.#session = undefined;
              onEnd?.();
            }),
          ),
        ),
      );

      this.#session = { fiber, cancel };

      return fiber;
    });
  }

  #sessionConsent(
    generation: number,
    openExternal: (url: string) => void | Promise<void>,
  ): LoopbackConsent<AccountSnapshot> {
    return this.#options.openConsent<AccountSnapshot>({
      callbackPath: SESSION_CALLBACK_PATH,
      pages: SESSION_PAGES,
      reasons: {
        refused: "Workspace access was not completed.",
        timedOut: "Workspace access timed out.",
      },
      authorizationUrl: ({ state, redirectUri, codeChallenge }) =>
        desktopSessionPageUrl(this.#options.hostedServiceBaseUrl, {
          state,
          codeChallenge,
          returnTo: redirectUri,
        }),
      exchange: (input) => this.#exchangeSession(generation, input),
      openExternal,
    });
  }

  #exchangeSession(
    generation: number,
    input: LoopbackExchange,
  ): Effect.Effect<LoopbackConsentOutcome<AccountSnapshot>> {
    return Effect.gen({ self: this }, function* () {
      const session = yield* this.#options.client.exchangeSessionCode({
        code: input.code,
        state: input.state,
        codeVerifier: input.codeVerifier,
      });

      const stored = yield* this.#readStored();

      const ours =
        stored !== undefined &&
        sameAccount(stored, {
          id: session.userId,
          email: session.email,
          provider: stored.provider,
        });

      const kept =
        stored !== undefined &&
        ours &&
        (yield* this.#storeCurrent(generation, {
          ...stored,
          id: session.userId,
          sessionToken: session.sessionToken,
        }));

      if (kept) return this.#account;
      yield* reportingFailure(
        this.#options.client.endSession(session.sessionToken),
        "Refused account session sign-out failed",
        this.#options.report,
      );

      return { reason: ours ? LOOPBACK_CONSENT_CANCELED : OTHER_BROWSER_ACCOUNT };
    }).pipe(Effect.catch((error) => Effect.succeed({ reason: error.message })));
  }

  #consent(
    provider: AccountProvider,
    generation: number,
    options: { again: boolean } = { again: false },
  ): LoopbackConsent<AccountSnapshot> {
    return this.#options.openConsent<AccountSnapshot>({
      callbackPath: CALLBACK_PATH,
      statePrefix: provider,
      source: connectionSource(provider),
      pages: SIGN_IN_PAGES,
      reasons: {
        refused: "Sign-in was not completed.",
        timedOut: "Sign-in timed out.",
      },
      authorizationUrl: ({ state, redirectUri, codeChallenge }) =>
        this.#options.client.authorizeUrl({
          redirectUri,
          state,
          codeChallenge,
        }),
      exchange: (input) => this.#exchange(provider, generation, input, options),
      continueTo: () => this.#continueToSession(),
      openExternal: (url) => this.#options.openExternal(url),
    });
  }

  #exchange(
    provider: AccountProvider,
    generation: number,
    input: LoopbackExchange,
    options: { again: boolean },
  ): Effect.Effect<LoopbackConsentOutcome<AccountSnapshot>> {
    return withIssuedAccountTokens({
      issue: this.#options.client.exchangeCode({
        code: input.code,
        codeVerifier: input.codeVerifier,
        redirectUri: input.redirectUri,
      }),
      use: (tokens) =>
        Effect.gen({ self: this }, function* () {
          const identity = yield* this.#options.client.userInfo(tokens.accessToken, provider);
          const replaced = options.again ? yield* this.#readStored() : undefined;

          if (!this.#isCurrent(generation)) return yield* Effect.fail(new SignInCanceled());

          if (replaced !== undefined && !sameAccount(replaced, identity)) {
            return yield* Effect.fail(
              new SignInFailed({ failure: SIGN_IN_FAILURE.UNFINISHED, message: OTHER_ACCOUNT }),
            );
          }

          const current = options.again ? ++this.#generation : generation;
          const session = replaced?.sessionToken ? { sessionToken: replaced.sessionToken } : {};

          if (!(yield* this.#storeCurrent(current, { ...tokens, ...identity, ...session }))) {
            return yield* Effect.fail(new SignInCanceled());
          }

          if (replaced?.refreshToken) {
            yield* reportingFailure(
              this.#options.client.revoke(replaced.refreshToken),
              "Replaced account token revocation failed",
              this.#options.report,
            );
          }

          yield* this.#options.startCapabilities;

          if (!this.#isCurrent(current)) return yield* Effect.fail(new SignInCanceled());

          return this.#account;
        }),
      revoke: (refreshToken) => this.#options.client.revoke(refreshToken),
      onRevokeFailure: (error) => {
        this.#options.report(`Rejected account token revocation failed: ${error.message}`);
      },
    }).pipe(
      Effect.catchTag("SignInCanceled", () =>
        Effect.succeed({ reason: LOOPBACK_CONSENT_CANCELED }),
      ),
      Effect.catch((error) => Effect.succeed({ reason: error.message })),
    );
  }

  #storeCurrent(
    generation: number,
    stored: StoredAccount,
    write?: AccountWrite,
  ): Effect.Effect<boolean> {
    return Effect.gen({ self: this }, function* () {
      if (!this.#isCurrent(generation)) return false;
      const next = yield* this.#options.store.setAccount(stored, write);

      if (!this.#isCurrent(generation)) return false;
      this.#unopened = false;
      this.#left = undefined;
      this.#account = next;
      yield* this.#publishChange();

      return true;
    });
  }

  #isCurrent(generation: number): boolean {
    return generation === this.#generation;
  }

  #accountStanding(stored: StoredAccount, generation: number): Effect.Effect<AccountStanding> {
    return Effect.gen({ self: this }, function* () {
      if (!this.#isCurrent(generation)) return ACCOUNT_STANDING.UNKNOWN;
      const standing = yield* this.#readStanding(stored, generation);

      return this.#isCurrent(generation) ? standing : ACCOUNT_STANDING.UNKNOWN;
    });
  }

  #readStanding(stored: StoredAccount, generation: number): Effect.Effect<AccountStanding> {
    return Effect.gen({ self: this }, function* () {
      const client = this.#options.client;

      const standingOf = (failure: AccountClientFailure) =>
        accountNotFound(failure) ? ACCOUNT_STANDING.GONE : ACCOUNT_STANDING.UNKNOWN;

      const held = yield* this.#readStored();

      if (held === undefined || !sameAccount(stored, held)) return ACCOUNT_STANDING.UNKNOWN;
      const read = yield* Effect.result(client.userInfo(held.accessToken, held.provider));

      if (Result.isSuccess(read)) return identityStanding(stored, read.success);

      if (!accessTokenNeedsRefresh(read.failure)) return standingOf(read.failure);

      if (!this.#isCurrent(generation)) return ACCOUNT_STANDING.UNKNOWN;
      yield* this.renewOnce();
      const renewed = yield* this.#readStored();

      if (renewed === undefined || renewed.accessToken === held.accessToken) {
        return ACCOUNT_STANDING.UNKNOWN;
      }

      const again = yield* Effect.result(client.userInfo(renewed.accessToken, renewed.provider));

      return Result.isSuccess(again)
        ? identityStanding(stored, again.success)
        : standingOf(again.failure);
    });
  }

  #deleteHosted(sessionToken: string): Effect.Effect<void, AccountClientFailure> {
    return this.#options.client.deleteUser(sessionToken);
  }

  #freshSession(): Effect.Effect<string, NoStoredAccount> {
    return Effect.gen({ self: this }, function* () {
      const landed = yield* this.obtainSession().pipe(Effect.orElseSucceed(() => false));
      const stored = landed ? yield* this.#readStored() : undefined;

      if (stored?.sessionToken === undefined) {
        return yield* Effect.fail(
          new NoStoredAccount({
            message: "No session of the Mac's own to delete the account with",
          }),
        );
      }

      return stored.sessionToken;
    });
  }
}

function sameAccount(stored: StoredAccount, identity: AccountIdentity): boolean {
  return stored.id !== undefined && identity.id !== undefined
    ? stored.id === identity.id
    : stored.email === identity.email;
}

function identityStanding(stored: StoredAccount, identity: AccountIdentity): AccountStanding {
  return sameAccount(stored, identity) ? ACCOUNT_STANDING.STANDS : ACCOUNT_STANDING.UNKNOWN;
}

function sameIdentity(stored: StoredAccount, identity: AccountIdentity): boolean {
  return (
    (identity.id === undefined || identity.id === stored.id) &&
    identity.email === stored.email &&
    identity.name === stored.name &&
    identity.pictureUrl === stored.pictureUrl &&
    identity.provider === stored.provider
  );
}

function mergedIdentity(stored: StoredAccount, identity: AccountIdentity): StoredAccount {
  return {
    accessToken: stored.accessToken,
    accessTokenExpiresAt: stored.accessTokenExpiresAt,
    refreshToken: stored.refreshToken,
    ...(stored.sessionToken ? { sessionToken: stored.sessionToken } : undefined),
    ...identity,
  };
}
