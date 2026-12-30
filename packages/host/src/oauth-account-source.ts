import { AccountClient, type AccountRenewalWindow, AccountSessionManager } from "@repo/credentials";
import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import {
  AccountRefreshFailed,
  type AccountToken,
  accountBearer,
  sessionBearer,
} from "@repo/features";
import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import { Effect, Layer, Option } from "effect";
import type { AccountSession, AccountSourceHost, AccountSourceSeam } from "./account-source.js";
import {
  AccountSource,
  PlatformRenewalWindow,
  PlatformTokenVault,
  SecretCipher,
  SignInConsent,
  type SignInConsentSeam,
} from "./effect/seams.js";

export interface OAuthAccountClient {
  readonly clientId: string;
  readonly sessionHandOff: boolean;
}

export const OAUTH_ACCOUNT_CLIENT = {
  DESKTOP: { clientId: FIRST_PARTY_OAUTH_CLIENT_ID.DESKTOP, sessionHandOff: true },
  IOS: { clientId: FIRST_PARTY_OAUTH_CLIENT_ID.IOS, sessionHandOff: false },
} as const satisfies Record<string, OAuthAccountClient>;

const oauthAccountSource = (
  client: OAuthAccountClient,
  tokens: Pick<AccountSourceSeam, "tokenCipher" | "tokenVault">,
): Effect.Effect<AccountSourceSeam, never, SignInConsent> =>
  Effect.gen(function* () {
    const consent = yield* SignInConsent;
    const renewalWindow = Option.getOrUndefined(yield* Effect.serviceOption(PlatformRenewalWindow));

    return {
      ...tokens,
      open: (host: AccountSourceHost) =>
        openOAuthSession(
          host,
          consent.open,
          client,
          renewalWindow,
          tokens.tokenVault === undefined,
        ),
    };
  });

export const oauthAccountSourceLayer: Layer.Layer<
  AccountSource,
  never,
  SecretCipher | SignInConsent
> = Layer.effect(
  AccountSource,
  Effect.gen(function* () {
    const cipher = yield* SecretCipher;

    return yield* oauthAccountSource(OAUTH_ACCOUNT_CLIENT.DESKTOP, { tokenCipher: cipher });
  }),
);

export const oauthVaultAccountSourceLayerFor = (
  client: OAuthAccountClient,
): Layer.Layer<AccountSource, never, PlatformTokenVault | SignInConsent> =>
  Layer.effect(
    AccountSource,
    Effect.gen(function* () {
      const vault = yield* PlatformTokenVault;

      return yield* oauthAccountSource(client, { tokenCipher: undefined, tokenVault: vault });
    }),
  );

const openOAuthSession = /* @__PURE__ */ Effect.fnUntraced(function* (
  host: AccountSourceHost,
  openConsent: SignInConsentSeam["open"],
  oauthClient: OAuthAccountClient,
  renewalWindow: AccountRenewalWindow | undefined,
  sealed: boolean,
): Effect.fn.Return<AccountSession> {
  const { store, runMode } = host;

  const client = new AccountClient({
    baseUrl: host.accountBaseUrl,
    clientId: oauthClient.clientId,
  });

  const session = yield* AccountSessionManager.make({
    client,
    store: {
      readAccount: () => Effect.orDie(store.readAccount()),
      setAccount: (stored, write) => Effect.orDie(store.setAccount(stored, write)),
      clearAccount: () => Effect.orDie(store.clearAccount()),
      accountToRevoke: () => Effect.orDie(store.accountToRevoke()),
    },
    hostedServiceBaseUrl: host.hostedServiceBaseUrl,
    requiresAccount: runMode.requiresAccount,
    openExternal: host.openExternal,
    openConsent,
    report: host.report,
    startCapabilities: host.startCapabilities,
    stopCapabilities: host.stopCapabilities,
    ...(sealed ? { closeKept: host.closeKept } : undefined),
    ...(renewalWindow === undefined ? undefined : { renewalWindow }),
  });

  const readStoredAccount = () =>
    session.readOpened(Effect.orElseSucceed(store.readAccount(), () => undefined));

  const token: AccountToken = {
    readAccessToken: () =>
      runMode.sendsNetwork
        ? Effect.map(readStoredAccount(), (account) => account?.accessToken)
        : Effect.succeed(undefined),
    readStanding: () =>
      runMode.sendsNetwork
        ? Effect.map(
            readStoredAccount(),
            (account) =>
              account && {
                accessToken: account.accessToken,
                expiresAt: account.accessTokenExpiresAt,
              },
          )
        : Effect.succeed(undefined),
    refreshAccount: session.renewOnce,
    readAccountKey: () => Effect.map(readStoredAccount(), (account) => account?.email),
  };

  const credential = accountBearer(token);

  const sessionCredential = oauthClient.sessionHandOff
    ? sessionBearer({
        ...token,
        readSessionToken: () =>
          runMode.sendsNetwork
            ? Effect.map(readStoredAccount(), (account) => account?.sessionToken)
            : Effect.succeed(undefined),
        obtainSession: () =>
          session.obtainSession().pipe(
            Effect.asVoid,
            Effect.mapError((failed) => new AccountRefreshFailed({ message: failed.message })),
          ),
      })
    : credential;

  return {
    snapshot: () => session.snapshot,
    tokensOpened: () => session.tokensOpened,
    changes: session.changes,
    initialize: Effect.gen(function* () {
      const initial: AccountSnapshot = runMode.requiresAccount
        ? yield* Effect.orDie(store.accountSnapshot())
        : { status: ACCOUNT_STATUS.SIGNED_OUT };

      session.initialize(initial);

      return initial;
    }),
    beginSignIn: (provider) => session.beginSignIn(provider),
    signInAgain: (provider) => session.signInAgain(provider),
    cancelSignIn: () => session.cancelSignIn(),
    signOut: () => session.signOut({ revokeRemote: true }),
    deleteEverywhere: () => session.deleteEverywhere(),
    refreshOnce: session.refreshOnce,
    token,
    credential,
    sessionCredential,
  };
});
