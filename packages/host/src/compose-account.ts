import { accountGateOpen, DeletionUnconfirmed, SignInFailed } from "@repo/credentials";
import {
  ACCOUNT_STATUS,
  type AccountSnapshot,
  signedInAccountId,
} from "@repo/credentials/snapshot";
import { type AccountToken, type CallCredential, resolvedCredential } from "@repo/features";
import { PRODUCT_ACCOUNT_ACTION, PRODUCT_EVENT } from "@repo/features/analytics";
import { layerNamedOnService } from "@repo/features/client-identity";
import {
  PICTURE_SOURCE_FAILURE,
  type PictureHeaderParams,
  type PictureHeaderView,
  type PictureSourceParams,
  type PictureSourceView,
  picturePathOf,
} from "@repo/features/picture-source-wire";
import { MP4_TYPE } from "@repo/features/video-signature";
import { SIGN_IN_FAILURE, type SignInFailure } from "@repo/features/words";
import { GATEWAY_EVENT, GATEWAY_METHOD, RefusedRefusal } from "@repo/gateway";
import { withoutTrailingSlash } from "@repo/wire";
import { Clock, Effect, FiberSet, Option, Result, type Scope, Stream } from "effect";
import { AccountAccessClient, accountAccessHolder } from "./account-access-client.js";
import { type AccountSession, DeletionSessionExpired } from "./account-source.js";
import {
  ACCOUNT_DELETE_SESSION_EXPIRED_REFUSAL,
  ACCOUNT_DELETE_UNCONFIRMED_REFUSAL,
} from "./acts.js";
import type { AppAccessSlice, SessionReplayState } from "./app-state.js";
import type { SettingsComposer } from "./compose-settings.js";
import type { Composer } from "./composer.js";
import type { ACCOUNT_ACTS } from "./contract/index.js";
import { HostKernelTag, lateService } from "./effect/kernel.js";
import { AccountSource, AppIdentity, PlatformScreensInProcess } from "./effect/seams.js";
import type { HostMethodTable } from "./gateway-door.js";
import { ActRefused, type HostActTable } from "./host-acts.js";

const SIGN_IN_REFUSED = "the sign-in did not finish";
const SIGN_OUT_REFUSED = "the sign-out did not finish";
const DELETE_REFUSED = "the account was not deleted";
const SUPPORT_ACCESS_REFUSED = "support access was not changed";

interface ExpiredRenewal {
  readonly authorization: string;
  readonly renewed: Effect.Effect<void>;
}

interface AccountLinks {
  readonly startCapabilities: Effect.Effect<void>;
  readonly stopCapabilities: Effect.Effect<void>;
}

export interface AccountComposer extends Composer {
  readonly acts: HostActTable<typeof ACCOUNT_ACTS>;
  readonly session: AccountSession;
  snapshot: () => AccountSnapshot;
  signedIn: () => boolean;
  capabilitiesActive: () => boolean;
  readonly token: AccountToken;
  readonly credential: CallCredential;
  readonly sessionCredential: CallCredential;
  sessionReplayState: Effect.Effect<SessionReplayState>;
  accessState: Effect.Effect<AppAccessSlice>;
  refreshAccess: Effect.Effect<void>;
  forgetAccess: Effect.Effect<void>;
  link: (links: AccountLinks) => Effect.Effect<void>;
}

const PICTURE_SOURCE_UNOFFERED = { failure: PICTURE_SOURCE_FAILURE.UNOFFERED } as const;

const PICTURE_SOURCE_SIGNED_OUT = { failure: PICTURE_SOURCE_FAILURE.SIGNED_OUT } as const;

const PICTURE_SOURCE_UNRENEWED = { failure: PICTURE_SOURCE_FAILURE.UNRENEWED } as const;

interface AccountDependencies {
  settings: SettingsComposer;
}

export const composeAccount = /* @__PURE__ */ Effect.fn("host/composeAccount")(function* (
  dependencies: AccountDependencies,
): Effect.fn.Return<
  AccountComposer,
  never,
  HostKernelTag | AccountSource | AppIdentity | Scope.Scope
> {
  const { settings } = dependencies;
  const kernel = yield* HostKernelTag;
  const source = yield* AccountSource;
  const identity = yield* AppIdentity;
  const { runMode, report } = kernel;
  const late = yield* lateService<AccountLinks>();
  const screensInProcess = Option.isSome(yield* Effect.serviceOption(PlatformScreensInProcess));
  const serviceOrigin = withoutTrailingSlash(kernel.hostedServiceBaseUrl);

  const session = yield* source.open({
    store: settings.store,
    accountBaseUrl: kernel.accountBaseUrl,
    hostedServiceBaseUrl: kernel.hostedServiceBaseUrl,
    runMode,
    report,
    openExternal: (url) => kernel.openExternal(url),
    startCapabilities: Effect.flatMap(late.value, (links) => links.startCapabilities),
    stopCapabilities: Effect.flatMap(late.value, (links) => links.stopCapabilities),
  });

  let previousAccount: AccountSnapshot = { status: ACCOUNT_STATUS.SIGNED_OUT };

  const accessClient = new AccountAccessClient({
    serviceBaseUrl: kernel.hostedServiceBaseUrl,
    credential: session.credential,
    sessionCredential: session.sessionCredential,
    httpClient: layerNamedOnService(
      { platform: identity.platform, version: identity.appVersion },
      kernel.hostedServiceBaseUrl,
    ),
  });

  const access = accountAccessHolder({
    client: accessClient,
    accountKey: () => {
      const account = session.snapshot();

      return account.status === ACCOUNT_STATUS.SIGNED_IN ? account.email : undefined;
    },
    publish: (next) => kernel.emit(GATEWAY_EVENT.ACCOUNT_ACCESS_CHANGED, next),
  });

  const accessReads = yield* FiberSet.make();

  const answeredPictures = new Map<string, string>();
  let answeredHeader: string | undefined;
  let expiredRenewal: ExpiredRenewal | undefined;

  const onAccountChange = /* @__PURE__ */ Effect.fnUntraced(function* (
    next: AccountSnapshot,
  ): Effect.fn.Return<void> {
    const signedIn = next.status === ACCOUNT_STATUS.SIGNED_IN;
    const wasSignedIn = previousAccount.status === ACCOUNT_STATUS.SIGNED_IN;

    const previousAccountKey =
      previousAccount.status === ACCOUNT_STATUS.SIGNED_IN ? previousAccount.email : undefined;

    const nextAccountKey = signedIn ? next.email : undefined;
    const [previousId, nextId] = [signedInAccountId(previousAccount), signedInAccountId(next)];

    const anotherPerson =
      wasSignedIn &&
      signedIn &&
      (previousId !== undefined && nextId !== undefined
        ? previousId !== nextId
        : previousAccountKey !== nextAccountKey);

    previousAccount = next;

    if (!signedIn) {
      answeredPictures.clear();
      answeredHeader = undefined;
      expiredRenewal = undefined;
    }

    if (previousAccountKey !== nextAccountKey) settings.forgetAccountPreferenceHydration();

    if (anotherPerson) yield* Effect.flatMap(late.value, (links) => links.stopCapabilities);

    if (wasSignedIn && signedIn && previousAccountKey !== nextAccountKey && !anotherPerson) {
      yield* settings.reconcileAccountPreferences();
    }

    if (signedIn && !wasSignedIn) sessionReplayEndedByDeletion = false;
    kernel.emit(GATEWAY_EVENT.ACCOUNT_CHANGED, next);
    yield* access.accountChanged;
    yield* settings.emitSettings();
    yield* emitSessionReplay;

    if (signedIn && !wasSignedIn) settings.recordProductEvent(PRODUCT_EVENT.ACCOUNT_SIGN_IN, {});

    if (anotherPerson) yield* Effect.flatMap(late.value, (links) => links.startCapabilities);
  });

  function capabilitiesActive(): boolean {
    return accountGateOpen(runMode, session.snapshot().status === ACCOUNT_STATUS.SIGNED_IN);
  }

  let sessionReplayEndedByDeletion = false;

  const sessionReplayState: Effect.Effect<SessionReplayState> = Effect.sync(() => {
    const account = session.snapshot();
    const permitted = runMode.sendsNetwork && !sessionReplayEndedByDeletion;

    if (account.status !== ACCOUNT_STATUS.SIGNED_IN || !account.id) return { permitted };

    return {
      permitted,
      accountId: account.id,
      email: account.email,
      ...(account.name ? { name: account.name } : undefined),
    };
  });

  const emitSessionReplay: Effect.Effect<void> = Effect.map(sessionReplayState, (replay) => {
    kernel.emit(GATEWAY_EVENT.SESSION_REPLAY_CHANGED, replay);
  });

  const refusedAs =
    (sentence: string) =>
    <A>(step: Effect.Effect<A, Error>): Effect.Effect<A, RefusedRefusal> =>
      step.pipe(
        Effect.tapError((error) =>
          Effect.sync(() => {
            report(`${sentence}: ${error.message}`);
          }),
        ),
        Effect.mapError(() => new RefusedRefusal({ message: sentence })),
      );

  const signInAnswer = (step: Effect.Effect<AccountSnapshot, Error>) =>
    step.pipe(
      Effect.map((account) => ({ account })),
      Effect.catch((error) =>
        Effect.sync(() => {
          report(`${SIGN_IN_REFUSED}: ${error.message}`);

          const failure: SignInFailure =
            error instanceof SignInFailed ? error.failure : SIGN_IN_FAILURE.UNFINISHED;

          return { failure };
        }),
      ),
    );

  const recordSignInStart: Effect.Effect<void> = Effect.suspend(() => {
    settings.recordProductEvent(PRODUCT_EVENT.ACCOUNT_ACTION, {
      account_action: PRODUCT_ACCOUNT_ACTION.SIGN_IN_START,
    });

    return settings.flushProductEvents;
  });

  const recordReturnFromSignIn = (launched: AccountSnapshot): void => {
    settings.recordProductEvent(PRODUCT_EVENT.ACCOUNT_ACTION, {
      account_action: PRODUCT_ACCOUNT_ACTION.SIGN_IN_START,
    });

    if (launched.status === ACCOUNT_STATUS.SIGNED_IN) {
      settings.recordProductEvent(PRODUCT_EVENT.ACCOUNT_SIGN_IN, {});
    }
  };

  const pictureSource = (picture: PictureSourceParams): Effect.Effect<PictureSourceView> =>
    Effect.gen(function* () {
      const current = yield* resolvedCredential(session.credential);
      const read = current.authorization ?? (() => Effect.succeed(undefined));
      const uri = `${serviceOrigin}${picturePathOf(picture)}`;
      const standing = yield* read();

      const refused =
        picture.renew === true
          ? (answeredPictures.get(uri) ?? answeredHeader ?? standing)
          : undefined;

      if (refused !== undefined) yield* Effect.ignore(current.renew?.() ?? Effect.void);
      const authorization = refused === undefined ? standing : yield* read();

      if (authorization === undefined) return PICTURE_SOURCE_SIGNED_OUT;

      if (authorization === refused) return PICTURE_SOURCE_UNRENEWED;
      answeredPictures.set(uri, authorization);

      return {
        uri,
        headers: { authorization, accept: MP4_TYPE },
      };
    });

  const renewedOncePerToken = (current: CallCredential, authorization: string) =>
    Effect.gen(function* () {
      if (expiredRenewal?.authorization !== authorization) {
        const renewed = yield* Effect.cached(Effect.ignore(current.renew?.() ?? Effect.void));
        expiredRenewal = { authorization, renewed };
      }

      yield* expiredRenewal.renewed;
    });

  const pictureHeader = (params: PictureHeaderParams): Effect.Effect<PictureHeaderView> =>
    Effect.gen(function* () {
      const current = yield* resolvedCredential(session.credential);
      const read = current.authorization ?? (() => Effect.succeed(undefined));
      const standing = yield* read();

      if (standing === undefined) return PICTURE_SOURCE_SIGNED_OUT;
      const expiresAt = yield* current.expiresAt?.() ?? Effect.succeed(undefined);

      const expired =
        params?.unexpired === true &&
        expiresAt !== undefined &&
        expiresAt <= (yield* Clock.currentTimeMillis);

      if (expired) yield* renewedOncePerToken(current, standing);
      const authorization = expired ? yield* read() : standing;

      if (authorization === undefined) return PICTURE_SOURCE_SIGNED_OUT;

      if (expired && authorization === standing) return PICTURE_SOURCE_UNRENEWED;

      if (params === undefined) answeredHeader = authorization;

      return { origin: serviceOrigin, headers: { authorization, accept: MP4_TYPE } };
    });

  const methods: HostMethodTable = {
    [GATEWAY_METHOD.ACCOUNT_SNAPSHOT]: () => Effect.succeed({ account: session.snapshot() }),
  };

  const acts: HostActTable<typeof ACCOUNT_ACTS> = {
    ACCOUNT_BEGIN_SIGN_IN: ({ provider }) =>
      Effect.andThen(recordSignInStart, signInAnswer(session.beginSignIn(provider))),
    ACCOUNT_CANCEL_SIGN_IN: () =>
      Effect.sync(() => {
        settings.recordProductEvent(PRODUCT_EVENT.ACCOUNT_ACTION, {
          account_action: PRODUCT_ACCOUNT_ACTION.SIGN_IN_CANCEL,
        });
        session.cancelSignIn();
      }),
    ACCOUNT_SIGN_OUT: () =>
      Effect.gen(function* () {
        settings.recordProductEvent(PRODUCT_EVENT.ACCOUNT_ACTION, {
          account_action: PRODUCT_ACCOUNT_ACTION.SIGN_OUT,
        });
        yield* settings.flushProductEvents;

        return yield* refusedAs(SIGN_OUT_REFUSED)(session.signOut());
      }),
    ACCOUNT_DELETE: () =>
      Effect.gen(function* () {
        settings.recordProductEvent(PRODUCT_EVENT.ACCOUNT_ACTION, {
          account_action: PRODUCT_ACCOUNT_ACTION.DELETE,
        });
        yield* settings.flushProductEvents;
        const deleted = yield* Effect.result(session.deleteEverywhere());

        if (Result.isFailure(deleted)) {
          report(`${DELETE_REFUSED}: ${deleted.failure.message}`);

          if (deleted.failure instanceof DeletionSessionExpired) {
            return yield* new ActRefused({ sentence: ACCOUNT_DELETE_SESSION_EXPIRED_REFUSAL });
          }

          if (deleted.failure instanceof DeletionUnconfirmed) {
            return yield* new ActRefused({ sentence: ACCOUNT_DELETE_UNCONFIRMED_REFUSAL });
          }

          return yield* new RefusedRefusal({ message: DELETE_REFUSED });
        }

        const snapshot = deleted.success;
        sessionReplayEndedByDeletion = true;
        yield* Effect.forkDetach(emitSessionReplay);

        return snapshot;
      }),
    ACCOUNT_SUPPORT_ACCESS: ({ grant }) =>
      Effect.gen(function* () {
        const pressedFor = signedInAccountId(session.snapshot());
        yield* session.confirmAccount?.() ?? Effect.void;

        if (pressedFor === undefined || signedInAccountId(session.snapshot()) !== pressedFor) {
          return yield* new RefusedRefusal({ message: SUPPORT_ACCESS_REFUSED });
        }

        const written = yield* Effect.result(accessClient.writeSupportAccess(grant));

        if (Result.isFailure(written)) {
          report(`${SUPPORT_ACCESS_REFUSED}: ${written.failure._tag}`);

          return yield* new RefusedRefusal({ message: SUPPORT_ACCESS_REFUSED });
        }

        yield* access.refresh;

        return { supportAccessUntil: written.success.supportAccessUntil };
      }),
    ACCOUNT_PICTURE_SOURCE: (picture) =>
      screensInProcess ? pictureSource(picture) : Effect.succeed(PICTURE_SOURCE_UNOFFERED),
    ACCOUNT_PICTURE_HEADER: (params) =>
      screensInProcess ? pictureHeader(params) : Effect.succeed(PICTURE_SOURCE_UNOFFERED),
  };

  return {
    methods,
    acts,
    session,
    snapshot: session.snapshot,
    signedIn: () => session.snapshot().status === ACCOUNT_STATUS.SIGNED_IN,
    capabilitiesActive,
    token: session.token,
    credential: session.credential,
    sessionCredential: session.sessionCredential,
    sessionReplayState,
    accessState: Effect.sync(access.current),
    refreshAccess: Effect.asVoid(FiberSet.run(accessReads, access.refresh)),
    forgetAccess: access.forget,
    link: (next) => Effect.asVoid(late.set(next)),
    lifetime: Effect.gen(function* () {
      const changes = yield* session.changes;
      previousAccount = yield* session.initialize;

      if (session.returnedFromSignIn && (yield* session.returnedFromSignIn)) {
        recordReturnFromSignIn(previousAccount);
      }

      yield* Effect.forkScoped(Stream.runForEach(changes, onAccountChange));
    }),
  };
});
