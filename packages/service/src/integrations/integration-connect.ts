import { createHash } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type KeyRing,
  openConnectToken,
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
  parseKeyRing,
  sealConnectToken,
} from "@repo/database/models/provider-key-seal";
import {
  INTEGRATION_LABEL_MAX,
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER_LIST,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { parsedUrl } from "@repo/features/parsed-url";
import {
  ConnectError,
  ConnectorInstallationRequiredError,
  type ConnectTokenResponse,
  getTokenResponse,
  NoValidTokenError,
  revokeToken,
  startAuthorization,
  UserAuthorizationRequiredError,
} from "@vercel/connect";
import { getCache } from "@vercel/functions";
import {
  Clock,
  Config,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import { readAccountPerson } from "../accounts/account-person.js";
import { AUTH_DEPLOYMENT_ENVIRONMENT, DEPLOYMENT_ENVIRONMENT } from "../auth/auth-deployment.js";
import { text } from "../core.js";
import { plain, secret } from "../environment.js";
import { INTEGRATION, type IntegrationDefinition } from "./integrations.js";
import { credentialFreeLine, namesSecret } from "./mcp-tools.js";

export const INTEGRATION_CONNECT_FAILURE = {
  NOT_CONFIGURED: "not-configured",
  NOT_AUTHORIZED: "not-authorized",
  UNAVAILABLE: "unavailable",
} as const;

export type IntegrationConnectFailureReason =
  (typeof INTEGRATION_CONNECT_FAILURE)[keyof typeof INTEGRATION_CONNECT_FAILURE];

const CONNECT_CODE_PATTERN = /^[a-z][a-z0-9_.-]{0,62}$/;

export class IntegrationConnectFailure extends Data.TaggedError("IntegrationConnectFailure")<{
  readonly reason: IntegrationConnectFailureReason;
  readonly code?: string;
  readonly status?: number;
}> {
  override get message(): string {
    const words: string[] = [`Vercel Connect answered ${this.reason}`];

    if (this.code !== undefined) words.push(this.code);

    if (this.status !== undefined) words.push(String(this.status));

    return words.join(" ");
  }
}

export interface IntegrationToken {
  readonly token: Redacted.Redacted;
  readonly accountName?: string;
}

interface IntegrationAuthorization {
  readonly url: string;
}

interface AllowedAccounts {
  readonly domains: readonly string[];
  readonly emails: readonly string[];
}

export interface ConnectorService {
  readonly configured: boolean;
  readonly allowedAccounts?: AllowedAccounts;
  readonly multipleAccounts: boolean;
  readonly addAccountPrompt?: string;
  readonly authorize: (
    subject: string,
    callbackUrl: string,
    options?: { readonly prompt?: string },
  ) => Effect.Effect<IntegrationAuthorization, IntegrationConnectFailure>;
  readonly token: (
    subject: string,
    options: { readonly fresh: boolean },
  ) => Effect.Effect<IntegrationToken, IntegrationConnectFailure>;
  readonly revoke: (subject: string) => Effect.Effect<void, IntegrationConnectFailure>;
}

export type IntegrationConnectService = Readonly<Record<IntegrationProvider, ConnectorService>>;

export class IntegrationConnect extends Context.Service<
  IntegrationConnect,
  IntegrationConnectService
>()("IntegrationConnect") {}

function subjectOf(subject: string) {
  return { subject: { type: "user", id: subject } } as const;
}

function failureOf(cause: unknown): IntegrationConnectFailure {
  if (!(cause instanceof ConnectError)) {
    return new IntegrationConnectFailure({ reason: INTEGRATION_CONNECT_FAILURE.UNAVAILABLE });
  }

  const reason =
    cause instanceof UserAuthorizationRequiredError || cause instanceof NoValidTokenError
      ? INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED
      : cause instanceof ConnectorInstallationRequiredError
        ? INTEGRATION_CONNECT_FAILURE.NOT_CONFIGURED
        : INTEGRATION_CONNECT_FAILURE.UNAVAILABLE;

  const code =
    cause.code !== undefined && CONNECT_CODE_PATTERN.test(cause.code) ? cause.code : undefined;

  return new IntegrationConnectFailure({
    reason,
    ...(code !== undefined ? { code } : undefined),
    ...(cause.status !== undefined ? { status: cause.status } : undefined),
  });
}

function isBrowserAddress(url: string): boolean {
  return parsedUrl(url)?.protocol === "https:";
}

const NOT_CONFIGURED = new IntegrationConnectFailure({
  reason: INTEGRATION_CONNECT_FAILURE.NOT_CONFIGURED,
});

const UNCONFIGURED_CONNECTOR: ConnectorService = {
  configured: false,
  multipleAccounts: false,
  authorize: () => Effect.fail(NOT_CONFIGURED),
  token: () => Effect.fail(NOT_CONFIGURED),
  revoke: () => Effect.fail(NOT_CONFIGURED),
};

export interface ConnectSdk {
  readonly startAuthorization: typeof startAuthorization;
  readonly getTokenResponse: typeof getTokenResponse;
  readonly revokeToken: typeof revokeToken;
}

const VERCEL_CONNECT_SDK: ConnectSdk = {
  startAuthorization,
  getTokenResponse,
  revokeToken,
};

const ACCOUNT_NAME_MAX = INTEGRATION_LABEL_MAX;

const ACCOUNT_EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

export function accountNameLine(candidate: string): string | undefined {
  const name = candidate.trim();

  const line =
    ACCOUNT_EMAIL_PATTERN.test(name) && !namesSecret(name) ? name : credentialFreeLine(name);

  return line === undefined || line.length > ACCOUNT_NAME_MAX ? undefined : line;
}

function nameRead<A>(schema: Schema.Decoder<A>, nameOf: (metadata: A) => string) {
  const read = Schema.decodeUnknownOption(schema);

  return ({ metadata }: ConnectTokenResponse) => Option.map(read(metadata), nameOf);
}

const GRANT_NAME_READS = [
  nameRead(Schema.Struct({ workspace_name: Schema.String }), (read) => read.workspace_name),
  nameRead(
    Schema.Struct({ team: Schema.Struct({ name: Schema.String }) }),
    (read) => read.team.name,
  ),
  nameRead(
    Schema.Struct({ organization: Schema.Struct({ name: Schema.String }) }),
    (read) => read.organization.name,
  ),
  nameRead(Schema.Struct({ organization_name: Schema.String }), (read) => read.organization_name),
];

function grantAccountName(response: ConnectTokenResponse): string | undefined {
  const candidates = [
    ...GRANT_NAME_READS.flatMap((read) => Option.toArray(read(response))),
    ...(response.name !== undefined ? [response.name] : []),
  ];

  for (const candidate of candidates) {
    const line = accountNameLine(candidate);

    if (line === undefined) continue;

    if (line === response.connector.uid || line === response.connector.id) continue;

    return line;
  }

  return undefined;
}

export type ConnectTokenStore = Pick<ReturnType<typeof getCache>, "get" | "set" | "delete">;

export interface ConnectTokenCache {
  readonly store: ConnectTokenStore;
  readonly ring: KeyRing;
}

const TOKEN_CACHE = {
  NAMESPACE: "connect-token-v1",
  EXPIRY_BUFFER: Duration.minutes(5),
  KEPT_AT_MOST: Duration.minutes(45),
} as const;

const CachedTokenSchema = Schema.fromJsonString(
  Schema.Struct({
    token: Schema.String,
    accountName: Schema.optional(Schema.String),
    expiresAt: Schema.Number,
  }),
);

const PAST_SDK_PROCESS_CACHE = true;

const decodeSealedEntry = Schema.decodeUnknownOption(Schema.String);

const encodeCachedToken = Schema.encodeSync(CachedTokenSchema);

const decodeCachedToken = Schema.decodeUnknownOption(CachedTokenSchema);

function tokenCacheKey(connector: string, subject: string): string {
  return createHash("sha256")
    .update(JSON.stringify([connector, subject]))
    .digest("hex");
}

function cacheStep<A>(step: string, run: () => Promise<A>): Effect.Effect<Option.Option<A>> {
  return Effect.tryPromise(run).pipe(
    Effect.map(Option.some),
    Effect.catch(() =>
      Effect.as(
        Effect.logWarning(`the Vercel Connect token cache failed to ${step}`),
        Option.none<A>(),
      ),
    ),
  );
}

const cachedToken = /* @__PURE__ */ Effect.fnUntraced(function* (
  { store, ring }: ConnectTokenCache,
  connector: string,
  subject: string,
): Effect.fn.Return<Option.Option<IntegrationToken>> {
  const kept = yield* cacheStep("read", () => store.get(tokenCacheKey(connector, subject)));

  const sealed = Option.flatMap(kept, decodeSealedEntry);

  if (Option.isNone(sealed)) return Option.none();
  const opened = openConnectToken(ring, { connector, subject }, sealed.value);

  if (Result.isFailure(opened)) return Option.none();
  const now = yield* Clock.currentTimeMillis;

  return Option.map(
    Option.filter(
      decodeCachedToken(Redacted.value(opened.success)),
      ({ expiresAt }) => expiresAt > now,
    ),
    ({ token, accountName }) => ({
      token: Redacted.make(token),
      ...(accountName !== undefined ? { accountName } : undefined),
    }),
  );
});

const keepToken = /* @__PURE__ */ Effect.fnUntraced(function* (
  { store, ring }: ConnectTokenCache,
  connector: string,
  subject: string,
  { token, accountName }: IntegrationToken,
  tokenExpiresAt: number,
): Effect.fn.Return<void> {
  const now = yield* Clock.currentTimeMillis;
  const latest = now + Duration.toMillis(TOKEN_CACHE.KEPT_AT_MOST);

  const namesExpiry = tokenExpiresAt > 0;

  const expiresAt = namesExpiry
    ? Math.min(tokenExpiresAt - Duration.toMillis(TOKEN_CACHE.EXPIRY_BUFFER), latest)
    : latest;

  const ttl = Math.floor((expiresAt - now) / 1000);

  if (ttl < 1) return;

  const sealed = sealConnectToken(
    ring,
    { connector, subject },
    Redacted.make(encodeCachedToken({ token: Redacted.value(token), accountName, expiresAt })),
  );

  yield* cacheStep("write", () => store.set(tokenCacheKey(connector, subject), sealed, { ttl }));
});

function forgetToken(
  { store }: ConnectTokenCache,
  connector: string,
  subject: string,
): Effect.Effect<void> {
  return Effect.asVoid(cacheStep("delete", () => store.delete(tokenCacheKey(connector, subject))));
}

export function vercelConnector(
  connector: string,
  sdk: ConnectSdk = VERCEL_CONNECT_SDK,
  cache?: ConnectTokenCache,
): ConnectorService {
  const issuedToken = Effect.fnUntraced(function* (
    subject: string,
    forceRefresh: boolean,
  ): Effect.fn.Return<
    { readonly issued: IntegrationToken; readonly expiresAt: number },
    IntegrationConnectFailure
  > {
    const response = yield* Effect.tryPromise({
      try: () => sdk.getTokenResponse(connector, subjectOf(subject), { forceRefresh }),
      catch: failureOf,
    });

    const accountName = grantAccountName(response);

    return {
      issued: {
        token: Redacted.make(response.token),
        ...(accountName !== undefined ? { accountName } : undefined),
      },
      expiresAt: response.expiresAt,
    };
  });

  return {
    configured: true,
    multipleAccounts: false,
    authorize: (subject, callbackUrl, options) =>
      Effect.tryPromise({
        try: () =>
          sdk.startAuthorization(connector, subjectOf(subject), {
            callbackUrl,
            ...(options?.prompt !== undefined ? { prompt: options.prompt } : undefined),
          }),
        catch: failureOf,
      }).pipe(
        Effect.flatMap(({ url }) =>
          isBrowserAddress(url)
            ? Effect.succeed({ url })
            : Effect.fail(
                new IntegrationConnectFailure({ reason: INTEGRATION_CONNECT_FAILURE.UNAVAILABLE }),
              ),
        ),
      ),
    token: Effect.fnUntraced(function* (subject, { fresh }) {
      if (cache === undefined) return (yield* issuedToken(subject, fresh)).issued;

      if (fresh) {
        yield* forgetToken(cache, connector, subject);
      } else {
        const kept = yield* cachedToken(cache, connector, subject);

        if (Option.isSome(kept)) return kept.value;
      }

      const { issued, expiresAt } = yield* issuedToken(subject, PAST_SDK_PROCESS_CACHE);
      yield* keepToken(cache, connector, subject, issued, expiresAt);

      return issued;
    }),
    revoke: (subject) =>
      Effect.tryPromise({
        try: () => sdk.revokeToken(connector, subjectOf(subject)),
        catch: failureOf,
      }).pipe(
        Effect.ensuring(cache === undefined ? Effect.void : forgetToken(cache, connector, subject)),
      ),
  };
}

export interface IntegrationGrantKey {
  readonly provider: IntegrationProvider;
  readonly connectSubject: string;
}

export const revokeIntegrationGrant = /* @__PURE__ */ Effect.fn("web/revokeIntegrationGrant")(
  function* ({
    provider,
    connectSubject,
  }: IntegrationGrantKey): Effect.fn.Return<void, never, IntegrationConnect> {
    const connector = (yield* IntegrationConnect)[provider];

    if (!connector.configured) return;
    yield* connector
      .revoke(connectSubject)
      .pipe(
        Effect.catch((failure) =>
          Effect.logWarning(
            `Vercel Connect could not revoke a ${INTEGRATION_NAME[provider]} grant`,
            failure.message,
          ),
        ),
      );
  },
);

export function revokeIntegrationGrants(
  userId: string,
  grants: readonly IntegrationGrantKey[],
): Effect.Effect<void, never, IntegrationConnect> {
  const firsts = INTEGRATION_PROVIDER_LIST.map((provider) => ({
    provider,
    connectSubject: userId,
  }));

  const others = grants.filter((grant) => grant.connectSubject !== userId);

  return Effect.forEach([...firsts, ...others], revokeIntegrationGrant, { discard: true });
}

const DOMAIN_ENTRY_PATTERN = /^@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

const EMAIL_ENTRY_PATTERN = /^[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

function allowedAccountsOf(value: string): AllowedAccounts {
  const entries = value
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== "");

  return {
    domains: entries.filter((entry) => DOMAIN_ENTRY_PATTERN.test(entry)),
    emails: entries.filter((entry) => EMAIL_ENTRY_PATTERN.test(entry)),
  };
}

function offeredTo(connector: ConnectorService, email: string | undefined): boolean {
  if (!connector.configured) return false;
  const allowed = connector.allowedAccounts;

  if (allowed === undefined) return true;

  if (email === undefined) return false;
  const address = email.trim().toLowerCase();

  return (
    allowed.emails.includes(address) || allowed.domains.some((domain) => address.endsWith(domain))
  );
}

export const accountIntegrationConnect = /* @__PURE__ */ Effect.fn("web/accountIntegrationConnect")(
  function* (
    userId: string,
  ): Effect.fn.Return<
    IntegrationConnectService,
    StoreFailure,
    IntegrationConnect | DatabaseServices
  > {
    const connect = yield* IntegrationConnect;

    const restricted = INTEGRATION_PROVIDER_LIST.some(
      (provider) => connect[provider].allowedAccounts !== undefined,
    );

    if (!restricted) return connect;
    const email = (yield* readAccountPerson(userId))?.email;

    // SAFETY: one entry per provider of INTEGRATION_PROVIDER_LIST, which is every provider.
    return Object.fromEntries(
      INTEGRATION_PROVIDER_LIST.map((provider) => [
        provider,
        offeredTo(connect[provider], email) ? connect[provider] : UNCONFIGURED_CONNECTOR,
      ]),
    ) as IntegrationConnectService;
  },
);

const SINGLE_ACCOUNT_WORDS: ReadonlySet<string> = new Set(["off", "false", "0"]);

const tokenCacheFromEnvironment = Config.map(
  Config.all({
    deployment: plain(AUTH_DEPLOYMENT_ENVIRONMENT.ENVIRONMENT),
    keys: secret(PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS),
  }),
  ({ deployment, keys }): ConnectTokenCache | undefined => {
    const ring = parseKeyRing(keys);

    const deployed =
      deployment === DEPLOYMENT_ENVIRONMENT.PRODUCTION ||
      deployment === DEPLOYMENT_ENVIRONMENT.PREVIEW;

    if (!deployed || Result.isFailure(ring)) return undefined;

    return {
      store: getCache({
        namespace: TOKEN_CACHE.NAMESPACE,
        keyHashFunction: (alreadyHashed) => alreadyHashed,
      }),
      ring: ring.success,
    };
  },
);

function connectorFromEnvironment(
  provider: IntegrationProvider,
  cache: ConnectTokenCache | undefined,
) {
  const {
    CONNECTOR_VARIABLE,
    ALLOWED_ACCOUNTS_VARIABLE,
    MULTIPLE_ACCOUNTS_VARIABLE,
    ADD_ACCOUNT_PROMPT,
  }: IntegrationDefinition = INTEGRATION[provider];

  if (CONNECTOR_VARIABLE === undefined || ALLOWED_ACCOUNTS_VARIABLE === undefined) {
    return Effect.succeed(UNCONFIGURED_CONNECTOR);
  }

  return Effect.map(
    Config.all([
      Config.option(Config.String(CONNECTOR_VARIABLE)),
      Config.option(Config.String(ALLOWED_ACCOUNTS_VARIABLE)),
      MULTIPLE_ACCOUNTS_VARIABLE === undefined
        ? Config.succeed(Option.none<string>())
        : Config.option(Config.String(MULTIPLE_ACCOUNTS_VARIABLE)),
    ]),
    ([connectorRead, allowedRead, multipleRead]): ConnectorService => {
      const connector = text(Option.getOrUndefined(connectorRead));

      if (connector === undefined) return UNCONFIGURED_CONNECTOR;

      const multipleAccounts =
        MULTIPLE_ACCOUNTS_VARIABLE !== undefined &&
        !Option.exists(multipleRead, (word) => SINGLE_ACCOUNT_WORDS.has(word.trim().toLowerCase()));

      const configured: ConnectorService = {
        ...vercelConnector(connector, VERCEL_CONNECT_SDK, cache),
        multipleAccounts,
        ...(ADD_ACCOUNT_PROMPT !== undefined
          ? { addAccountPrompt: ADD_ACCOUNT_PROMPT }
          : undefined),
      };

      return Option.match(allowedRead, {
        onNone: () => configured,
        onSome: (listed) => ({ ...configured, allowedAccounts: allowedAccountsOf(listed) }),
      });
    },
  );
}

export const integrationConnectFromEnvironment: Layer.Layer<
  IntegrationConnect,
  Config.ConfigError
> = Layer.effect(
  IntegrationConnect,
  Effect.map(
    Effect.flatMap(tokenCacheFromEnvironment, (cache) =>
      Effect.forEach(INTEGRATION_PROVIDER_LIST, (provider) =>
        Effect.map(
          connectorFromEnvironment(provider, cache),
          (connector) => [provider, connector] as const,
        ),
      ),
    ),
    // SAFETY: the entries are one per provider of INTEGRATION_PROVIDER_LIST, which is every provider.
    (entries) => Object.fromEntries(entries) as IntegrationConnectService,
  ),
);
