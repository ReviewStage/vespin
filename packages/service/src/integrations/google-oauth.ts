import { createHash, createHmac } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  deleteGoogleOAuthGrant,
  googleOAuthGrantOf,
  saveGoogleOAuthAccessToken,
  saveGoogleOAuthGrant,
} from "@repo/database/models/google-oauth-grant-store";
import {
  type KeyRing,
  PROVIDER_KEY_ENCRYPTION_ENVIRONMENT,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import type { IntegrationProvider } from "@repo/features/integration-wire";
import {
  Config,
  type Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { text } from "../core.js";
import {
  type ConnectorService,
  INTEGRATION_CONNECT_FAILURE,
  type IntegrationConnect,
  IntegrationConnectFailure,
  type IntegrationConnectFailureReason,
  type IntegrationSignInReturn,
  type IntegrationToken,
  integrationConnectLayer,
  UNCONFIGURED_CONNECTOR,
} from "./integration-connect.js";
import { INTEGRATION, type IntegrationDefinition } from "./integrations.js";

const GOOGLE_OAUTH_ENVIRONMENT = {
  CLIENT_ID: "GOOGLE_OAUTH_CLIENT_ID",
  CLIENT_SECRET: "GOOGLE_OAUTH_CLIENT_SECRET",
} as const;

export const GOOGLE_OAUTH_ENDPOINT = {
  AUTHORIZE: "https://accounts.google.com/o/oauth2/v2/auth",
  TOKEN: "https://oauth2.googleapis.com/token",
  REVOKE: "https://oauth2.googleapis.com/revoke",
} as const;

const CALLBACK_QUERY = { STATE: "state", CODE: "code", ERROR: "error" } as const;

const GRANT_CODE = /^[A-Za-z0-9._~/-]{1,512}$/u;

const CONSENT = "consent";

const PKCE_PURPOSE = "vespin/google-oauth/pkce";

const GOOGLE_CALL_DEADLINE = Duration.seconds(10);

const REFRESH_AHEAD_MS = 60_000;

const REFUSED_GRANT = "invalid_grant";

const decodeOAuthError = Schema.decodeUnknownOption(Schema.Struct({ error: Schema.String }));

export interface GoogleOAuthClient {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
  readonly ring: KeyRing;
}

const ExchangedSchema = Schema.Struct({
  access_token: Schema.String,
  expires_in: Schema.Number,
  refresh_token: Schema.String,
});

const RefreshedSchema = Schema.Struct({
  access_token: Schema.String,
  expires_in: Schema.Number,
});

function failed(reason: IntegrationConnectFailureReason, status?: number) {
  return new IntegrationConnectFailure({
    reason,
    ...(status !== undefined ? { status } : undefined),
  });
}

const UNAVAILABLE = failed(INTEGRATION_CONNECT_FAILURE.UNAVAILABLE);

const NOT_AUTHORIZED = failed(INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED);

function redirectOf(
  callbackUrl: string,
): { readonly redirectUri: string; readonly state: string } | undefined {
  const url = URL.parse(callbackUrl);
  const state = url?.searchParams.get(CALLBACK_QUERY.STATE);

  if (url === null || state === null || state === undefined || url.protocol !== "https:") {
    return undefined;
  }

  return { redirectUri: `${url.origin}${url.pathname}`, state };
}

function base64url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

function pkceVerifier(client: GoogleOAuthClient, state: string): string {
  return base64url(
    createHmac("sha256", Redacted.value(client.clientSecret))
      .update(`${PKCE_PURPOSE}\u0000${state}`)
      .digest(),
  );
}

function pkceChallenge(verifier: string): string {
  return base64url(createHash("sha256").update(verifier).digest());
}

function googleAuthorizeUrl(
  client: GoogleOAuthClient,
  scopes: readonly string[],
  callbackUrl: string,
  prompt: string | undefined,
): string | undefined {
  const redirect = redirectOf(callbackUrl);

  if (redirect === undefined) return undefined;
  const url = new URL(GOOGLE_OAUTH_ENDPOINT.AUTHORIZE);
  url.searchParams.set("client_id", client.clientId);
  url.searchParams.set("redirect_uri", redirect.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("state", redirect.state);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set(
    "prompt",
    prompt === undefined || prompt === CONSENT ? CONSENT : `${prompt} ${CONSENT}`,
  );
  url.searchParams.set("code_challenge", pkceChallenge(pkceVerifier(client, redirect.state)));
  url.searchParams.set("code_challenge_method", "S256");

  return url.toString();
}

function googleCall<A>(
  form: Readonly<Record<string, string>>,
  url: string,
  schema: Schema.Codec<A, unknown>,
): Effect.Effect<A, IntegrationConnectFailure, HttpClient.HttpClient> {
  const request = HttpClientRequest.post(url).pipe(
    HttpClientRequest.acceptJson,
    HttpClientRequest.bodyUrlParams(form),
  );

  return Effect.flatMap(HttpClient.HttpClient, (client) =>
    client.execute(request).pipe(
      Effect.mapError(() => UNAVAILABLE),
      Effect.flatMap((response) => {
        if (response.status < 200 || response.status >= 300) {
          return Effect.flatMap(Effect.option(response.json), (body) => {
            const refused = Option.exists(
              Option.flatMap(body, decodeOAuthError),
              ({ error }) => error === REFUSED_GRANT,
            );

            return Effect.fail(
              failed(
                refused
                  ? INTEGRATION_CONNECT_FAILURE.NOT_AUTHORIZED
                  : INTEGRATION_CONNECT_FAILURE.UNAVAILABLE,
                response.status,
              ),
            );
          });
        }

        return HttpClientResponse.schemaBodyJson(schema)(response).pipe(
          Effect.mapError(() => UNAVAILABLE),
        );
      }),
      Effect.timeoutOrElse({
        duration: GOOGLE_CALL_DEADLINE,
        orElse: () => Effect.fail(UNAVAILABLE),
      }),
    ),
  );
}

type GoogleServices = DatabaseServices | HttpClient.HttpClient;

function issued(accessToken: Redacted.Redacted<string>, expiresAt: Date): IntegrationToken {
  return { token: accessToken, expiresAt: expiresAt.getTime() };
}

function lapsesAt(now: DateTime.Utc, expiresInSeconds: number): Date {
  return new Date(now.epochMilliseconds + expiresInSeconds * 1000);
}

export function googleConnector(
  client: GoogleOAuthClient,
  provider: IntegrationProvider,
  scopes: readonly string[],
): ConnectorService<GoogleServices> {
  const clientForm = {
    client_id: client.clientId,
    client_secret: Redacted.value(client.clientSecret),
  };

  const stored = <A, E>(effect: Effect.Effect<A, E, GoogleServices>) =>
    effect.pipe(
      Effect.catch((cause) =>
        cause instanceof IntegrationConnectFailure
          ? Effect.fail(cause)
          : Effect.andThen(
              Effect.logWarning(`the ${provider} Google grant could not be stored or read`),
              Effect.fail(UNAVAILABLE),
            ),
      ),
    );

  const settle = Effect.fnUntraced(function* ({
    userId,
    subject,
    callbackUrl,
  }: IntegrationSignInReturn) {
    const redirect = redirectOf(callbackUrl);
    const query = URL.parse(callbackUrl)?.searchParams;
    const code = query?.get(CALLBACK_QUERY.CODE);

    if (
      redirect === undefined ||
      query?.get(CALLBACK_QUERY.ERROR) !== null ||
      code === null ||
      code === undefined ||
      !GRANT_CODE.test(code)
    ) {
      return yield* Effect.fail(NOT_AUTHORIZED);
    }

    const exchanged = yield* googleCall(
      {
        ...clientForm,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirect.redirectUri,
        code_verifier: pkceVerifier(client, redirect.state),
      },
      GOOGLE_OAUTH_ENDPOINT.TOKEN,
      ExchangedSchema,
    );

    const accessToken = Redacted.make(exchanged.access_token);
    const accessTokenExpiresAt = lapsesAt(yield* DateTime.now, exchanged.expires_in);

    yield* stored(
      saveGoogleOAuthGrant(client.ring, {
        userId,
        provider,
        connectSubject: subject,
        accessToken,
        refreshToken: Redacted.make(exchanged.refresh_token),
        accessTokenExpiresAt,
      }),
    );

    return issued(accessToken, accessTokenExpiresAt);
  });

  const token = Effect.fnUntraced(function* (
    subject: string,
    { fresh }: { readonly fresh: boolean },
  ) {
    const grant = yield* stored(
      googleOAuthGrantOf(client.ring, { provider, connectSubject: subject }),
    );

    if (Option.isNone(grant)) return yield* Effect.fail(NOT_AUTHORIZED);
    const now = yield* DateTime.now;
    const standing = grant.value;

    if (
      !fresh &&
      standing.accessTokenExpiresAt.getTime() - REFRESH_AHEAD_MS > now.epochMilliseconds
    ) {
      return issued(standing.accessToken, standing.accessTokenExpiresAt);
    }

    const refreshed = yield* googleCall(
      {
        ...clientForm,
        grant_type: "refresh_token",
        refresh_token: Redacted.value(standing.refreshToken),
      },
      GOOGLE_OAUTH_ENDPOINT.TOKEN,
      RefreshedSchema,
    );

    const accessToken = Redacted.make(refreshed.access_token);
    const accessTokenExpiresAt = lapsesAt(now, refreshed.expires_in);

    yield* stored(
      saveGoogleOAuthAccessToken(client.ring, {
        userId: standing.userId,
        provider,
        connectSubject: subject,
        accessToken,
        accessTokenExpiresAt,
      }),
    );

    return issued(accessToken, accessTokenExpiresAt);
  });

  const revoke = Effect.fnUntraced(function* (subject: string) {
    const key = { provider, connectSubject: subject };
    const grant = yield* stored(googleOAuthGrantOf(client.ring, key));

    if (Option.isNone(grant)) return yield* stored(deleteGoogleOAuthGrant(key));

    const revoked = yield* Effect.result(
      googleCall(
        { token: Redacted.value(grant.value.refreshToken) },
        GOOGLE_OAUTH_ENDPOINT.REVOKE,
        Schema.Unknown,
      ),
    );

    yield* stored(deleteGoogleOAuthGrant(key));

    if (Result.isFailure(revoked)) return yield* Effect.fail(revoked.failure);
  });

  return {
    configured: true,
    multipleAccounts: false,
    authorize: (_subject, callbackUrl, options) => {
      const url = googleAuthorizeUrl(client, scopes, callbackUrl, options?.prompt);

      return url === undefined ? Effect.fail(UNAVAILABLE) : Effect.succeed({ url });
    },
    settle,
    token,
    revoke,
  };
}

const googleOAuthClientFromEnvironment = Effect.gen(function* () {
  const read = yield* Config.all({
    clientId: Config.option(Config.String(GOOGLE_OAUTH_ENVIRONMENT.CLIENT_ID)),
    clientSecret: Config.option(Config.Redacted(GOOGLE_OAUTH_ENVIRONMENT.CLIENT_SECRET)),
    keys: Config.option(Config.Redacted(PROVIDER_KEY_ENCRYPTION_ENVIRONMENT.KEYS)),
  });

  const clientId = text(Option.getOrUndefined(read.clientId));
  const clientSecret = text(Option.getOrUndefined(Option.map(read.clientSecret, Redacted.value)));

  if (clientId === undefined || clientSecret === undefined)
    return Option.none<GoogleOAuthClient | undefined>();
  const ring = Option.map(read.keys, parseKeyRing);

  if (Option.isNone(ring) || Result.isFailure(ring.value)) {
    yield* Effect.logError(
      "Google sign-in is set up without readable provider key encryption keys",
    );

    return Option.some(undefined);
  }

  return Option.some<GoogleOAuthClient | undefined>({
    clientId,
    clientSecret: Redacted.make(clientSecret),
    ring: ring.value.success,
  });
});

function googleScopesOf(provider: IntegrationProvider): readonly string[] | undefined {
  const { GOOGLE_OAUTH_SCOPES }: IntegrationDefinition = INTEGRATION[provider];

  return GOOGLE_OAUTH_SCOPES;
}

export const integrationConnectWithGoogleFromEnvironment: Layer.Layer<
  IntegrationConnect,
  Config.ConfigError,
  GoogleServices
> = Layer.unwrap(
  Effect.gen(function* () {
    const google = yield* googleOAuthClientFromEnvironment;
    const services = yield* Effect.context<GoogleServices>();

    return integrationConnectLayer((provider) => {
      const scopes = googleScopesOf(provider);

      if (scopes === undefined || Option.isNone(google)) return undefined;

      if (google.value === undefined) return UNCONFIGURED_CONNECTOR;

      return providedConnector(googleConnector(google.value, provider, scopes), services);
    });
  }),
);

function providedConnector(
  connector: ConnectorService<GoogleServices>,
  services: Context.Context<GoogleServices>,
): ConnectorService {
  return {
    ...connector,
    authorize: (subject, callbackUrl, options) =>
      Effect.provideContext(connector.authorize(subject, callbackUrl, options), services),
    settle: (signIn) => Effect.provideContext(connector.settle(signIn), services),
    token: (subject, options) => Effect.provideContext(connector.token(subject, options), services),
    revoke: (subject) => Effect.provideContext(connector.revoke(subject), services),
  };
}
