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

/** Why a sign-in again that landed on another account is refused. */
const OTHER_ACCOUNT = `That sign-in is a different ${PRODUCT_NAME} account.`;

/**
 * How long after a refresh grant was first sent the same token may be sent
 * again for an answer that was lost. Note that the service answers a spent
 * token again with the pair its rotation issued only for a minute after that
 * rotation (`refreshTokenReuseInterval`), and that rotation came after the
 * first send, so the last resend leaves before the minute is up with room for
 * its own trip.
 */
const GRANT_RESEND_WINDOW = Duration.seconds(45);

/** The wait before the first resend of a grant whose answer was lost, doubled before each one after. */
const GRANT_RESEND_FIRST_WAIT = Duration.seconds(1);

/**
 * How much of the platform's hold a grant needs left before it is sent: the
 * account client's 15-second deadline on one request, and the store write
 * that keeps its answer after it.
 */
const GRANT_NEEDS_HELD = Duration.seconds(20);

/** Why a session hand-off from a browser signed in as someone else is refused. */
const OTHER_BROWSER_ACCOUNT = `That browser is signed in to a different ${PRODUCT_NAME} account.`;

/** The path the hosted authorize route sends the code back to. */
const CALLBACK_PATH = "/callback";

/** The path the hand-off page sends the session code back to. */
const SESSION_CALLBACK_PATH = "/session";

/**
 * The landing cards this sign-in leaves the browser on. Every string is fixed
 * by the build; nothing the redirect carried is ever interpolated.
 */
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

/**
 * The landing cards the session hand-off leaves the browser on. A sign-in
 * that continues into the hand-off ends on these rather than on the
 * sign-in's own, so a hand-off that fails says the account is signed in
 * all the same.
 */
const SESSION_PAGES = {
  granted: SIGN_IN_PAGES.granted,
  notGranted: {
    title: "Workspace access was not completed",
    body: `You're signed in to ${PRODUCT_NAME}. To manage a workspace's members, return to ${PRODUCT_NAME} and try again.`,
  },
} as const;

/**
 * Whose mark the landing card carries. Only the two identity providers have
 * one; anything else draws our own mark alone rather than a wrong one.
 */
function connectionSource(provider: AccountProvider): LoopbackConnectionSource | undefined {
  if (provider === LOOPBACK_CONNECTION_SOURCE.GOOGLE) return LOOPBACK_CONNECTION_SOURCE.GOOGLE;

  if (provider === LOOPBACK_CONNECTION_SOURCE.GITHUB) return LOOPBACK_CONNECTION_SOURCE.GITHUB;

  return undefined;
}

/**
 * The presses on Cancel a sign-in waiting on a sign-out reads back once it
 * ends: one cell per round of presses, set when Cancel withdraws them, so a
 * press withdraws every sign-in waiting and none begun after it.
 */
interface WaitingPresses {
  withdrawn: boolean;
}

/** What the session is doing beside the account it holds (`lifecycle.ts`), with the fiber each kind but idle runs. */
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

/** What a write of the account is: a renewal's, whose tokens the service already rotated, or any other. */
export interface AccountWrite {
  /** A renewal's: where it can't be written, the store keeps it for the run rather than lose a pair the service no longer takes back. */
  readonly renewal: boolean;
}

/** The write a renewal's grant and its identity read keep their answer with. */
const RENEWAL_WRITE: AccountWrite = { renewal: true };

interface AccountSessionStore {
  readAccount(): Effect.Effect<StoredAccount | undefined>;
  setAccount(account: StoredAccount, write?: AccountWrite): Effect.Effect<AccountSnapshot>;
  clearAccount(): Effect.Effect<AccountSnapshot>;
}

/** A sign-in the developer withdrew, or a later attempt took the generation from: an ordinary end, never reported. */
class SignInCanceled extends Data.TaggedError("SignInCanceled") {}

/** A grant left unsent because the platform would stop the app before it and its write could finish. */
class GrantOutlivesHold extends Data.TaggedError("GrantOutlivesHold") {}

/** A renewal where the platform names no window: nothing will stop the app, so its time is unbounded. */
function unheld<A, E>(
  use: (timeLeft: Effect.Effect<Duration.Duration>) => Effect.Effect<A, E>,
): Effect.Effect<A, E> {
  return use(Effect.succeed(Duration.infinity));
}

/**
 * A sign-in that could not be completed: `failure` is the key the panel says
 * it in, and `message` the consent's own reason, for the host's log alone.
 */
/** The line a renewal the service refused writes down before it signs the account out. */
export const RENEWAL_REFUSED = "The service refused the account's renewal, so it signs out.";

export class SignInFailed extends Data.TaggedError("SignInFailed")<{
  readonly failure: SignInFailure;
  readonly message: string;
}> {}

/** The failure a trip's refusal stands for: the consent's own where it named one, else that it did not finish. */
function signInFailed(outcome: {
  reason: string;
  failure?: SignInFailure | undefined;
}): SignInFailed {
  return new SignInFailed({
    failure: outcome.failure ?? SIGN_IN_FAILURE.UNFINISHED,
    message: outcome.reason,
  });
}

/** A deletion asked for with no stored credential to make it under. */
export class NoStoredAccount extends Data.TaggedError("NoStoredAccount")<{
  readonly message: string;
}> {}

/**
 * A deletion refused under a session the service no longer takes, where
 * nothing the Mac holds could tell whether the account is gone: it is
 * neither said deleted nor signed in again, and the Mac stays as it was.
 */
export class DeletionUnconfirmed extends Data.TaggedError("DeletionUnconfirmed")<{
  readonly message: string;
}> {}

/** What the Mac's own tokens say of the account a refused deletion was asked for. */
const ACCOUNT_STANDING = {
  STANDS: "stands",
  GONE: "gone",
  UNKNOWN: "unknown",
} as const;

type AccountStanding = (typeof ACCOUNT_STANDING)[keyof typeof ACCOUNT_STANDING];

/**
 * Whether a send's failure leaves its grant to be sent again (`#grant`): a
 * lost answer, or, on a resend, an `invalid_grant` that may be the first
 * grant's rotation still being written; never a send the hold left unsent.
 */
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

/**
 * A step of the sign-out whose failure is written down and never held against
 * the sign-out itself: an account that could not tell the service it was
 * leaving still leaves this machine.
 */
function reportingFailure<A, E>(
  effect: Effect.Effect<A, E>,
  what: string,
  report: (line: string) => void,
): Effect.Effect<void> {
  return Effect.catchCause(effect, (cause) =>
    // An interruption is not a failure of the step and is never written down
    // as one: it is the caller ending this fiber, and it stands.
    Cause.hasInterruptsOnly(cause)
      ? Effect.interrupt
      : Effect.sync(() => {
          report(`${what}: ${Cause.pretty(cause)}`);
        }),
  ).pipe(Effect.asVoid);
}

/**
 * When a renewal may run, on a platform that can stop the app mid-request:
 * a refresh grant rotates the refresh token, so a renewal whose answer is
 * never kept presents the rotated token next time, a replay the service
 * answers by revoking every token the account holds on this client. The
 * iPhone opens it only while the app stands in the foreground, and keeps the
 * app running through a renewal's grant and its store write.
 */
export interface AccountRenewalWindow {
  /** Whether a renewal may start now, as the platform reads its app's own state. */
  readonly open: () => boolean;
  /**
   * Runs a renewal's grant and the write that keeps its answer, while the
   * platform keeps the app running through both, handing it how much longer
   * that hold keeps the app running: none where the platform refused it.
   */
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
  /**
   * Stands up each consent trip: the desktop's loopback
   * (`@repo/credentials/node`), handed in so this manager reaches no Node.
   */
  openConsent: OpenConsent;
  /** Where a step's failure that is never held against the sign-out is written down. */
  report: (line: string) => void;
  startCapabilities: Effect.Effect<void>;
  stopCapabilities: Effect.Effect<void>;
  /** When a renewal may run; always, and with nothing held, where the platform names no window. */
  renewalWindow?: AccountRenewalWindow;
}

export class AccountSessionManager {
  /**
   * The manager as an effect that builds its own `PubSub`, since Effect gives
   * it no constructor that is not itself an effect: `compose-account.ts`
   * yields one per host lifetime rather than reaching for `new` outside a run.
   */
  static make(options: AccountSessionManagerOptions): Effect.Effect<AccountSessionManager> {
    return Effect.map(
      PubSub.unbounded<AccountSnapshot>(),
      (changesPubSub) => new AccountSessionManager(options, changesPubSub),
    );
  }

  readonly #options: AccountSessionManagerOptions;
  /** One refresh however many callers ask for it at once; every ask joins the flight already under way. */
  readonly refreshOnce: () => Effect.Effect<void>;
  /**
   * One refresh grant however many callers ask for it at once, `refresh`'s
   * own included. Note that two grants on one refresh token are a replay to
   * Better Auth, which answers the second by revoking every token the account
   * holds on this client, so no second flight may ever start beside this one.
   */
  readonly renewOnce: () => Effect.Effect<void>;
  readonly #changesPubSub: PubSub.PubSub<AccountSnapshot>;
  /**
   * Every snapshot this session settles on, in order, as the subscription a
   * subscriber's own fiber pumps rather than a callback this class runs: the
   * subscribe is the acquire (`PubSub.subscribe`, a scoped effect) and the
   * subscriber's scope closing is the release, so nothing here holds a
   * handle to give back.
   */
  readonly changes: Effect.Effect<Stream.Stream<AccountSnapshot>, never, Scope.Scope>;
  #account: AccountSnapshot = { status: ACCOUNT_STATUS.SIGNED_OUT };
  /** Moved by every change of the account, so work begun before one stores nothing over it (`#storeCurrent`). */
  #generation = 0;
  /**
   * The token whose grant a renewal left unanswered and the time its resends
   * must stop by, kept so a later renewal of the same token resends inside
   * the first grant's window rather than a fresh one (`#grant`).
   */
  #unanswered: { readonly refreshToken: string; readonly deadline: number } | undefined;
  /**
   * One trip, the sign-out a refused renewal started, or nothing, moved only
   * through `#move`. Note that only that sign-out stands here, the one
   * `refresh` and a sign-in wait on and no renewal does; a sign-out pressed
   * ends the trip standing and moves nothing else.
   */
  #lifecycle: SessionLifecycle = IDLE;
  /** The session hand-off under way, which runs beside a trip rather than in place of one. */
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

  initialize(account: AccountSnapshot): void {
    this.#account = account;
  }

  cancelSignIn(): void {
    const standing = this.#lifecycle;

    if (standing.kind === ACCOUNT_LIFECYCLE.SIGNING_OUT) {
      // A press during the wait withdraws every sign-in waiting, and a fresh
      // round of presses stands for any begun after it.
      standing.presses.withdrawn = true;
      this.#move({ ...standing, presses: { withdrawn: false } });

      return;
    }

    if (standing.kind !== ACCOUNT_LIFECYCLE.IDLE) standing.cancel();
  }

  #move(next: SessionLifecycle): void {
    this.#lifecycle = moveAccountLifecycle(this.#lifecycle, next);
  }

  /**
   * Ends the trip standing, if one does: moved back to idle first, so the
   * trip's own ending finds nothing left to settle, then its consent
   * withdrawn. A trip begun under a generation a sign-out moved could never
   * store what it lands, so it is not left listening for a browser.
   */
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

  /**
   * `effect` as the fiber a lifecycle kind holds, which moves the lifecycle
   * back to idle as it ends unless a later move already passed it over.
   * Note that the fiber is forked onto the scheduler rather than started at
   * once, so the move that stores it always lands before this ending runs.
   */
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
      // Everything up to the cleared account is one uninterruptible step, as
      // the promise it replaces was by construction: the departure is reported
      // before the credential is cleared and the cadences are disarmed, so a
      // fiber cut between them — a Gateway request whose connection closed, a
      // quit — would leave a panel saying signed out over a credential still
      // on disk and loops still running. The revocation after it is the
      // remote's own business and may be cut like any other call.
      const stored = yield* Effect.uninterruptible(this.#clearAccount());

      if (options.revokeRemote && stored?.refreshToken) {
        yield* reportingFailure(
          this.#options.client.revoke(stored.refreshToken),
          "Account token revocation failed",
          this.#options.report,
        );
      }

      if (options.revokeRemote && stored?.sessionToken) {
        yield* reportingFailure(
          this.#options.client.endSession(stored.sessionToken),
          "Account session sign-out failed",
          this.#options.report,
        );
      }

      return this.#account;
    });
  }

  /** The departure as this machine keeps it, answering the account that left. */
  #clearAccount(): Effect.Effect<StoredAccount | undefined> {
    return Effect.gen({ self: this }, function* () {
      this.#generation += 1;
      this.#endTrip();
      this.#session?.cancel();
      this.#account = { status: ACCOUNT_STATUS.SIGNED_OUT };
      yield* this.#publishChange();
      const stored = yield* this.#options.store.readAccount();

      // The clearing and the capability stop run together rather than in a
      // fixed order: what the sign-out guarantees is that both have settled
      // before the account it reports is the cleared one.
      const [cleared] = yield* Effect.all(
        [this.#options.store.clearAccount(), this.#options.stopCapabilities],
        { concurrency: 2 },
      );

      this.#account = cleared;
      yield* this.#publishChange();

      return stored;
    });
  }

  deleteEverywhere(): Effect.Effect<
    AccountSnapshot,
    NoStoredAccount | DeletionUnconfirmed | AccountClientFailure
  > {
    return Effect.gen({ self: this }, function* () {
      // Note that the account is held from before it is read: a sign-out or sign-in landing while the deletion runs stops it before it asks a session or a delete for whatever account stands then.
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

      const stored = yield* this.#options.store.readAccount();

      if (!stored) {
        return yield* Effect.fail(
          new NoStoredAccount({ message: "No stored account credential to delete with" }),
        );
      }

      yield* stillHeld;
      // Note that Better Auth deletes the account under the Mac's own session, so one is asked for where none is held, and a fresh one where the service finds the one held too old, a sign-in through the browser's hand-off page each.
      const held = stored.sessionToken ?? (yield* this.#freshSession());
      yield* stillHeld;
      const deleted = yield* Effect.result(this.#deleteHosted(held));

      if (Result.isFailure(deleted)) {
        if (deletionSessionRefused(deleted.failure)) {
          // Note that a session the service no longer takes may be one a lost answer's deletion ended, or one that lapsed, so the account is looked for first: a sign-in for an account that is gone would make a new one.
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
      const stored = yield* this.#options.store.readAccount();

      if (!stored || !this.#options.requiresAccount) return;
      const generation = this.#generation;

      const identity = yield* Effect.result(
        this.#options.client.userInfo(stored.accessToken, stored.provider),
      );

      if (Result.isSuccess(identity)) {
        if (sameIdentity(stored, identity.success)) return;
        const current = yield* this.#options.store.readAccount();

        // Note that an identity read a renewal overtook writes nothing, since its pair is the one the renewal rotated away; the renewal's own identity read keeps the identity.
        if (current?.refreshToken !== stored.refreshToken) return;

        if (!(yield* this.#storeCurrent(generation, mergedIdentity(stored, identity.success))))
          return;
        yield* this.#publishChange();

        return;
      }

      if (!accessTokenNeedsRefresh(identity.failure)) return;
      yield* this.renewOnce();
      // Note that the launch's refresh holds nothing a teardown needs, so it
      // alone waits for the sign-out a refused renewal started.
      const standing = this.#lifecycle;

      if (standing.kind === ACCOUNT_LIFECYCLE.SIGNING_OUT) yield* Fiber.await(standing.fiber);
    });
  }

  /**
   * The refresh grant, for a caller whose token the service already refused
   * (RFC 6749 section 1.5). The refusal is the verdict, so no userinfo read
   * comes first: Better Auth answers a token it no longer holds with 400
   * `invalid_request` rather than a 401, and a read taking that as a token
   * still good would leave a dead one standing on every call after it.
   *
   * Two refusals sign the account out: the grant's own `invalid_grant`, and
   * a 401 on the token the grant just answered, read once as the account's
   * identity is. A refusal that signs out starts the sign-out and does not
   * wait on it, because a renewal's caller may hold a lock the sign-out's capability stop
   * needs: the Plans read holds the tasks lock while it waits here, and
   * `tasks.reset` waits on that lock, so waiting would deadlock both.
   */
  #renew(): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      // Note that the generation is taken before the read, so tokens read across a sign-in never pass for the account that signed in.
      const generation = this.#generation;
      const stored = yield* this.#options.store.readAccount();

      if (!stored || !this.#options.requiresAccount || !this.#isCurrent(generation)) return;
      const window = this.#options.renewalWindow;

      // Note that a renewal waits for the window rather than risk an answer the platform never lets the app keep; the caller's refused call fails as it would offline.
      if (window !== undefined && !window.open()) return;
      const finishing = window?.whileFinishing ?? unheld;

      // The grant and the write that keeps its answer run as one, so the platform holds the app through both.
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

        // Note that a grant left unsent spent nothing, so the account stays on the pair it holds.
        if (Predicate.isTagged(failure, "GrantOutlivesHold")) return;

        if (accountFailureAction(failure) === ACCOUNT_FAILURE_ACTION.SIGN_OUT) {
          this.#options.report(RENEWAL_REFUSED);
          yield* this.#signOutRefused(generation);
        }

        return;
      }

      const renewedAccount = granted.account;

      // The renewed tokens are already stored by the time the identity read
      // below is made, so a read that fails leaves the account signed in on
      // them rather than undoing the renewal; it is written down, not held.
      if (!granted.kept) return;

      const next = yield* Effect.result(
        this.#options.client.userInfo(renewedAccount.accessToken, stored.provider),
      );

      if (Result.isSuccess(next)) {
        // Note that an unchanged identity writes nothing more, so a renewal whose pair the store holds for the run never fails on a second write.
        if (sameIdentity(renewedAccount, next.success)) return;

        if (!(yield* this.#storeCurrent(generation, mergedIdentity(renewedAccount, next.success))))
          return;
        yield* this.#publishChange();

        return;
      }

      // Note that a token the service refuses the moment it minted it means
      // the grant stands on nothing the service still takes, so the account
      // signs out as a refused grant does, rather than renewing again on
      // every call while each fresh token is refused in turn.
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

  /**
   * One refresh grant, sent again while its answer is lost (RFC 9700 section
   * 4.14.2). A grant that failed without the service's verdict may have
   * rotated the token all the same, and the service takes that spent token
   * back with the rotated pair only for a minute; presented any later, as the
   * next refused call would, it deletes every token of the account's chain.
   * So the same token goes again, with growing waits, until the service
   * answers it or the window closes, and the caller is left the last failure.
   *
   * Note that a later renewal of a token whose grant is still unanswered
   * keeps that grant's window (`#unanswered`), since the service's minute
   * runs from its rotation, not from the later renewal. Note too that the
   * window is read before each wait, so none is begun that no
   * resend could follow, and again after it, just before the resend, since
   * iOS may suspend the app mid-wait and fire it minutes late. Note too
   * that a resend's `invalid_grant` is no verdict while the window stands:
   * the service marks the spent token revoked before it saves the answer it
   * replays, so a resend that lands while the first grant is still being
   * written is refused, and the next one is answered.
   *
   * Each send, the first and every resend, goes only while the platform's
   * hold has room for it and its write (`timeLeft`), since an app stopped
   * mid-grant loses the answer of a rotation that send may itself have made:
   * a first send that never reached the service leaves its resend the one
   * that rotates. A send left unsent fails as `GrantOutlivesHold` and spends
   * nothing; the token it held back is the one the next renewal presents.
   */
  #grant(
    refreshToken: string,
    timeLeft: Effect.Effect<Duration.Duration>,
  ): Effect.Effect<AccountTokens, AccountClientFailure | GrantOutlivesHold> {
    return Effect.gen({ self: this }, function* () {
      const held = this.#unanswered?.refreshToken === refreshToken ? this.#unanswered : undefined;
      // Whether this token's grant is known to be unanswered, from an earlier renewal or a send of this one.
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

      // Note that a grant still unanswered keeps its window for the next renewal of its token.
      const settle = () => {
        const failure = Result.isFailure(sent) ? sent.failure : undefined;

        const unanswered =
          failure !== undefined &&
          (Predicate.isTagged(failure, "GrantOutlivesHold") ? lost : grantUnanswered(failure));

        this.#unanswered = unanswered ? { refreshToken, deadline } : undefined;

        return Effect.fromResult(sent);
      };

      // The first send's refusal is the service's verdict, unless its token's grant is still unanswered, when it is a resend.
      if (Result.isFailure(sent) && !sentAgainAfter(sent.failure, lost)) return yield* settle();

      while (Result.isFailure(sent)) {
        lost = true;

        // A wait no resend could follow inside the window is never begun, so the renewal's callers aren't held through it.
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

  /**
   * The sign-out a refused renewal starts, for the account it was asked for
   * and only where none stands already, not waited on (`#renew`). Note that
   * the trip standing is ended here rather than by the sign-out's own
   * clearing, because the sign-out stands in its place from now on and
   * nothing starts while it does.
   */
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

  /**
   * The one trip, as the fiber every concurrent ask joins. The trip is forked
   * rather than run in the asking fiber, so an ask that is itself interrupted
   * — a Gateway request whose connection closed — leaves the consent standing
   * for the developer's own press rather than ending it, exactly as the held
   * promise it replaces did.
   */
  beginSignIn(provider: AccountProvider): Effect.Effect<AccountSnapshot, SignInFailed> {
    // The decision, the fork, and the store of the fiber are one
    // uninterruptible step, the same guarantee `singleFlightEffect`'s own
    // semaphore states: a second ask landing between them would start a second
    // trip, and an interruption between them would leave the account signing
    // in with no fiber behind it and a cancel that does nothing. Only the join
    // is interruptible, and an ask interrupted there leaves the consent
    // standing for the developer's own press, exactly as the held promise did.
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen({ self: this }, function* () {
        const standing = this.#lifecycle;

        // Note that a sign-out a refused renewal started is let finish first,
        // because its capability stop and cleared account would otherwise
        // land over the session this sign-in starts. A cancel pressed during
        // the wait withdraws this press; otherwise it is asked again over
        // whatever the sign-out left.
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

        // A sign-in again only stands over a signed-in account, so one still
        // standing here is over an account already gone.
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

  /**
   * The trip taken again over a session that stands, for a grant only a new
   * sign-in renews: GitHub's, which the service reads repositories with. The
   * standing session is kept until the new one lands, so a withdrawn or failed
   * trip leaves the developer signed in as before, and a trip that lands on
   * another account is refused, its tokens revoked, rather than swapping the
   * person under the window. Answers whether a new session landed through the
   * provider asked for, so an ask for another provider while one runs
   * answers no rather than joining it; over no session it is the ordinary
   * sign-in.
   */
  signInAgain(provider: AccountProvider): Effect.Effect<boolean, SignInFailed> {
    // The same one uninterruptible decide-fork-store as `beginSignIn`'s.
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen({ self: this }, function* () {
        const standing = this.#lifecycle;

        // Note that an account a refused renewal is signing out is as good as
        // gone, so the ask waits on that sign-out as a first sign-in does
        // rather than opening a trip the sign-out would end.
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

        // A first sign-in that already landed may still be finishing its
        // trip; the trip again is taken once it ends.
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

      // A withdrawn sign-in — the developer's own press, or a later attempt
      // taking the generation out from under this one — is an ordinary end.
      // Anything else is a failure the panel has to be able to report.
      if (outcome.reason === LOOPBACK_CONSENT_CANCELED) return this.#account;

      return yield* Effect.fail(signInFailed(outcome));
    });
  }

  /**
   * A session of the Mac's own asked for apart from a sign-in: for an
   * account signed in before the Mac held one, or one whose session the
   * service no longer takes. Opens the hand-off page in the browser, which
   * signs a signed-out browser in first, and answers whether a session
   * landed; an ask while one is under way joins it.
   */
  obtainSession(): Effect.Effect<boolean, SignInFailed> {
    // The same one uninterruptible decide-fork-store as `beginSignIn`'s.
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

  /**
   * Where a sign-in sends the browser once its tokens are stored: on to the
   * hand-off page, through a session trip whose page is handed to the
   * sign-in's own redirect rather than opened in a tab of its own, so the
   * whole sign-in is one trip through the browser. An account that already
   * holds a session, a trip already under way, and a trip that could not
   * listen all answer nothing, and the sign-in ends on its own card.
   */
  #continueToSession(): Effect.Effect<string | undefined> {
    return Effect.gen({ self: this }, function* () {
      const stored = yield* this.#options.store.readAccount();

      if (!stored || stored.sessionToken !== undefined || this.#session) return undefined;
      const page = yield* Deferred.make<string | undefined>();

      const settle = (url: string | undefined) => {
        Deferred.doneUnsafe(page, Exit.succeed(url));
      };

      yield* this.#startSession(this.#generation, settle, () => settle(undefined));

      return yield* Deferred.await(page);
    });
  }

  /** Forks one session trip under the generation it was asked in, and holds it until it ends. */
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

  /**
   * Trades the hand-off's code for the Mac's session and keeps it beside the
   * tokens. A session for anyone but the stored account is refused, since a
   * browser signed in as someone else hands that someone's session over; an
   * account stored before it named an id is matched by address and takes the
   * session's id with it. A session nobody keeps — refused, or landed after a sign-out — is ended
   * on the service rather than left live.
   */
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

      const stored = yield* this.#options.store.readAccount();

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
      // The hosted authorize route reads which provider was chosen back off
      // the state it issued, so the choice rides in front of the entropy.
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

  /**
   * Trades the code for tokens and stands the session up on them. Everything
   * the tokens are for happens inside the issue-and-use guard, so a sign-in
   * that cannot be completed revokes what it was just issued rather than
   * leaving a live refresh token nobody holds.
   */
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
          const replaced = options.again ? yield* this.#options.store.readAccount() : undefined;

          if (!this.#isCurrent(generation)) return yield* Effect.fail(new SignInCanceled());

          if (replaced !== undefined && !sameAccount(replaced, identity)) {
            return yield* Effect.fail(
              new SignInFailed({ failure: SIGN_IN_FAILURE.UNFINISHED, message: OTHER_ACCOUNT }),
            );
          }

          // Note that a sign-in again takes the generation from the session it
          // replaces, so a refresh of the old one still out stores nothing over it.
          const current = options.again ? ++this.#generation : generation;
          // The same person's session outlives a sign-in again, which renews
          // only the OAuth grant.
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
      this.#account = next;
      yield* this.#publishChange();

      return true;
    });
  }

  #isCurrent(generation: number): boolean {
    return generation === this.#generation;
  }

  /**
   * Whether the account a deletion was asked for still stands, as the Mac's
   * own tokens find it, and only while that account is still the one this
   * Mac held when the deletion began (`generation`): a sign-out or a sign-in
   * landing since makes the answer unknown, so nothing the caller does on it
   * reaches another account, even one under the same address.
   */
  #accountStanding(stored: StoredAccount, generation: number): Effect.Effect<AccountStanding> {
    return Effect.gen({ self: this }, function* () {
      if (!this.#isCurrent(generation)) return ACCOUNT_STANDING.UNKNOWN;
      const standing = yield* this.#readStanding(stored, generation);

      return this.#isCurrent(generation) ? standing : ACCOUNT_STANDING.UNKNOWN;
    });
  }

  /**
   * The identity read under the tokens stored now, and once more after a
   * renewal where the access token is refused. Only the provider's own
   * answer that the account is gone counts as gone; a refused grant, an
   * outage, or another person counts as unknown, since a revoked grant
   * answers as a deleted account's does. Note that the renewal is the one
   * flight every caller shares (`renewOnce`), which reads the refresh token
   * it trades from the store itself, because a second grant on one refresh
   * token is a replay Better Auth answers by revoking every token the Mac
   * holds.
   */
  #readStanding(stored: StoredAccount, generation: number): Effect.Effect<AccountStanding> {
    return Effect.gen({ self: this }, function* () {
      const client = this.#options.client;

      const standingOf = (failure: AccountClientFailure) =>
        accountNotFound(failure) ? ACCOUNT_STANDING.GONE : ACCOUNT_STANDING.UNKNOWN;

      const held = yield* this.#options.store.readAccount();

      // Note that a held account other than the one the deletion was asked for says nothing of it.
      if (held === undefined || !sameAccount(stored, held)) return ACCOUNT_STANDING.UNKNOWN;
      const read = yield* Effect.result(client.userInfo(held.accessToken, held.provider));

      if (Result.isSuccess(read)) return identityStanding(stored, read.success);

      if (!accessTokenNeedsRefresh(read.failure)) return standingOf(read.failure);

      // Note that a renewal is never started for an account that replaced this one while its identity was read, since a refused one signs that account out.
      if (!this.#isCurrent(generation)) return ACCOUNT_STANDING.UNKNOWN;
      yield* this.renewOnce();
      const renewed = yield* this.#options.store.readAccount();

      // A renewal that stored nothing new was refused or did not answer, which says nothing of the account.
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

  /** A new session of the Mac's own, asked for through the browser and read back from the store; refused where none landed. */
  #freshSession(): Effect.Effect<string, NoStoredAccount> {
    return Effect.gen({ self: this }, function* () {
      const landed = yield* this.obtainSession().pipe(Effect.orElseSucceed(() => false));
      const stored = landed ? yield* this.#options.store.readAccount() : undefined;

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

/** Whether an identity is the stored account's person: by the service's id where both carry one, else by email. */
function sameAccount(stored: StoredAccount, identity: AccountIdentity): boolean {
  return stored.id !== undefined && identity.id !== undefined
    ? stored.id === identity.id
    : stored.email === identity.email;
}

/** The account standing where the service names the stored account's person, unknown where it names anyone else. */
function identityStanding(stored: StoredAccount, identity: AccountIdentity): AccountStanding {
  return sameAccount(stored, identity) ? ACCOUNT_STANDING.STANDS : ACCOUNT_STANDING.UNKNOWN;
}

/** Whether the stored identity already says all the service does; a stored account missing the service's id is not, so a refresh records it. */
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
    refreshToken: stored.refreshToken,
    ...(stored.sessionToken ? { sessionToken: stored.sessionToken } : undefined),
    ...identity,
  };
}
