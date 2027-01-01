import { createHash } from "node:crypto";
import { createAppAuth, type InstallationAuthOptions } from "@octokit/auth-app";
import { Octokit, type OctokitOptions } from "@octokit/core";
import { type PaginatingEndpoints, paginateRest } from "@octokit/plugin-paginate-rest";
import { type ThrottlingOptions, throttling } from "@octokit/plugin-throttling";
import type {
  EndpointOptions,
  Endpoints,
  RequestInterface,
  RequestParameters,
} from "@octokit/types";
import Bottleneck from "bottleneck";
import {
  Clock,
  Context,
  Duration,
  Effect,
  Exit,
  Layer,
  Option,
  Predicate,
  Redacted,
  Schema,
} from "effect";
import * as HttpClient from "effect/http/HttpClient";
import {
  type GitHubFailure,
  GitHubForbidden,
  GitHubNotFound,
  GitHubRateLimited,
  GitHubRejected,
  GitHubUnauthorized,
  GitHubUnavailable,
  GitHubUnreadable,
} from "./github-failure.js";
import { githubFetch, type Kept } from "./github-fetch.js";
import type { GitHubHoldStore } from "./github-hold-store.js";
import {
  type GitHubIdentity,
  type GitHubIdentityKind,
  IDENTITY_KIND,
  RATE_SCOPE_KIND,
} from "./github-identity.js";
import {
  type AnswerHeaders,
  answered,
  HeldRequest,
  type HoldState,
  heldUntil,
  holdStateOf,
  type IdentityState,
  type RouteOf,
  recordRate,
  refused,
} from "./github-rate.js";

const API_VERSION = "2022-11-28";

const MEMBERS_KEPT = 128;

const STATUS = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  TOO_MANY_REQUESTS: 429,
  FIRST_CLIENT_ERROR: 400,
  FIRST_SERVER_ERROR: 500,
} as const;

const GRAPHQL_ERROR = {
  RATE_LIMITED: "RATE_LIMITED",
  NOT_FOUND: "NOT_FOUND",
  FORBIDDEN: "FORBIDDEN",
} as const;

const RATE_LIMIT_WORDS = /rate limit/iu;
const SECONDARY_LIMIT_WORDS = /\bsecondary rate\b/iu;

const NEXT_PAGE = /rel="next"/u;

const SSO_HEADER = "x-github-sso";

const GRAPHQL_RESOURCE = "graphql";

const QUEUE_SPAN = {
  NAME: "github.queue",
  IDENTITY: "github.identity",
} as const;

const OAUTH_BASE_URL = "https://github.com";
const OAUTH_TOKEN_ROUTE = "POST /login/oauth/access_token";
const REFRESH_GRANT = "refresh_token";

const MintedToken = Schema.Struct({ token: Schema.String, expiresAt: Schema.String });

export interface GitHubAppOptions {
  readonly appId: number | string;
  readonly privateKey: Redacted.Redacted<string>;
  readonly userAgent: string;
  readonly throttleGroups?: GitHubThrottleGroups;
  readonly onRateLimited?: Effect.Effect<void>;
}

export interface GitHubThrottleGroups {
  readonly write?: Bottleneck.Group;
  readonly search?: Bottleneck.Group;
  readonly notifications?: Bottleneck.Group;
}

export interface InstallationToken {
  readonly token: Redacted.Redacted<string>;
  readonly expiresAt: Date;
}

export interface InstallationGrant {
  readonly installationId: number;
  readonly repositoryIds?: ReadonlyArray<number>;
  readonly repositoryNames?: ReadonlyArray<string>;
  readonly permissions?: Readonly<Record<string, string>>;
}

export interface GitHubOAuthClient {
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted<string>;
}

interface GitHubWebFlowCode {
  readonly code: string;
  readonly redirectUrl: string;
  readonly codeVerifier: string;
}

export const AUTHORIZATION_PART = { TOKEN: "token", GRANT: "grant" } as const;

export type AuthorizationPart = (typeof AUTHORIZATION_PART)[keyof typeof AUTHORIZATION_PART];

export interface GitHubOAuth {
  readonly exchangeCode: (flow: GitHubWebFlowCode) => Effect.Effect<GitHubAnswer, GitHubFailure>;
  readonly refreshToken: (
    refreshToken: Redacted.Redacted<string>,
  ) => Effect.Effect<GitHubAnswer, GitHubFailure>;
  readonly revoke: (
    token: Redacted.Redacted<string>,
    part: AuthorizationPart,
  ) => Effect.Effect<void, GitHubFailure>;
}

export interface GitHubAnswer {
  readonly data: unknown;
}

export type GraphqlVariable =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<GraphqlVariable>
  | { readonly [name: string]: GraphqlVariable };

type PageMetadataKey =
  | "total_count"
  | "incomplete_results"
  | "repository_selection"
  | "total_commits";

type PageData<R extends keyof PaginatingEndpoints> = PaginatingEndpoints[R]["response"]["data"];

type GitHubPageItem<R extends keyof PaginatingEndpoints> =
  PageData<R> extends ReadonlyArray<infer Item>
    ? Item
    : PageData<R>[Exclude<keyof PageData<R>, PageMetadataKey>] extends ReadonlyArray<infer Item>
      ? Item
      : never;

interface PageOf<Item> {
  readonly data: ReadonlyArray<Item>;
  readonly headers: { readonly link?: string };
}

interface GitHubPaging<Item> {
  readonly maxPages: number;
  readonly enough?: (items: ReadonlyArray<Item>, pages: number) => boolean;
}

interface GitHubRequestOptions {
  readonly headers?: Readonly<Record<string, string>>;
  readonly parseSuccessResponseBody?: false;
}

export interface GitHubClient {
  readonly request: <R extends keyof Endpoints>(
    route: R,
    parameters?: Endpoints[R]["parameters"] & GitHubRequestOptions,
  ) => Effect.Effect<Endpoints[R]["response"], GitHubFailure>;
  readonly paginate: <R extends keyof PaginatingEndpoints>(
    route: R,
    parameters: PaginatingEndpoints[R]["parameters"] & GitHubRequestOptions,
    options: GitHubPaging<GitHubPageItem<R>>,
  ) => Effect.Effect<ReadonlyArray<GitHubPageItem<R>>, GitHubFailure>;
  readonly graphql: <A>(
    document: string,
    variables: Readonly<Record<string, GraphqlVariable>>,
    schema: Schema.Decoder<A>,
  ) => Effect.Effect<A, GitHubFailure>;
  readonly graphqlPartial: <A>(
    document: string,
    variables: Readonly<Record<string, GraphqlVariable>>,
    schema: Schema.Decoder<A>,
  ) => Effect.Effect<GraphqlPartial<A>, GitHubFailure>;
}

interface GraphqlError {
  readonly type?: string;
  readonly message: string;
}

interface GraphqlPartial<A> {
  readonly data: A | undefined;
  readonly errors: ReadonlyArray<GraphqlError>;
}

const HeaderValue = Schema.Union([Schema.String, Schema.Number, Schema.Undefined]);

const Rejection = Schema.Struct({
  message: Schema.optional(Schema.String),
  status: Schema.optional(Schema.Number),
  response: Schema.optional(
    Schema.Struct({
      headers: Schema.optional(Schema.Record(Schema.String, HeaderValue)),
      data: Schema.optional(Schema.Unknown),
    }),
  ),
  errors: Schema.optional(Schema.Array(Schema.Unknown)),
  data: Schema.optional(Schema.Unknown),
  held: Schema.optional(
    Schema.Struct({
      identity: Schema.Literals([
        IDENTITY_KIND.APP,
        IDENTITY_KIND.INSTALLATION,
        IDENTITY_KIND.MEMBER,
      ]),
      until: Schema.Number,
    }),
  ),
});

type Rejection = typeof Rejection.Type;

const decodeRejection = Schema.decodeUnknownOption(Rejection);

const UNREAD_REJECTION: Rejection = { message: "GitHub request failed" };

const TypedError = Schema.Struct({ type: Schema.String });

const SaidError = Schema.Struct({ message: Schema.String });

const SaidRefusal = Schema.Struct({
  message: Schema.String,
  errors: Schema.optional(
    Schema.Array(
      Schema.Struct({
        message: Schema.optional(Schema.String),
        field: Schema.optional(Schema.String),
        code: Schema.optional(Schema.String),
      }),
    ),
  ),
});

function refusalWords(refusal: typeof SaidRefusal.Type): ReadonlyArray<string> {
  const details = (refusal.errors ?? []).flatMap((error) => {
    if (error.message !== undefined) return [error.message];
    const named = [error.field, error.code].filter((word) => word !== undefined).join(" ");

    return named === "" ? [] : [named];
  });

  return [refusal.message, ...details];
}

const NO_GRAPHQL_ERRORS: ReadonlyArray<unknown> = [];

const PartialError = Schema.Struct({
  type: Schema.optionalKey(Schema.String),
  message: Schema.String,
});

const ErroredData = Schema.Struct({ errors: Schema.Array(Schema.Unknown) });

interface Conduct {
  readonly before: () => Promise<void>;
  readonly answered: (headers: AnswerHeaders) => Promise<void>;
  readonly refused: (route: RouteOf, rejection: Rejection) => Promise<void>;
}

declare module "@octokit/core" {
  interface OctokitOptions {
    conduct?: Conduct;
  }
}

type Dequeued = () => void;

interface CallOptions {
  readonly enqueued: () => Dequeued;
  readonly fetch: ReturnType<typeof githubFetch>;
  readonly signal: AbortSignal;
  readonly parseSuccessResponseBody?: false;
}

declare module "@octokit/types" {
  interface RequestRequestOptions {
    enqueued?: () => Dequeued;
    dequeued?: Dequeued | undefined;
  }
}

function markQueued(octokit: Octokit): Record<string, never> {
  octokit.hook.before("request", (endpoint) => {
    endpoint.request.dequeued = endpoint.request.enqueued?.();
  });

  return {};
}

function conduct(octokit: Octokit, options: OctokitOptions): Record<string, never> {
  const handed = options.conduct;

  if (handed === undefined) return {};
  octokit.hook.wrap("request", async (request, endpoint) => {
    endpoint.request.dequeued?.();
    await handed.before();
    endpoint.headers["x-github-api-version"] ??= API_VERSION;
    const route = { method: endpoint.method, url: endpoint.url };

    try {
      const response = await request(endpoint);
      await handed.answered(response.headers);

      return response;
    } catch (error) {
      await handed.refused(
        route,
        Option.getOrElse(decodeRejection(error), () => UNREAD_REJECTION),
      );
      throw error;
    }
  });

  return {};
}

const GitHubOctokit = Octokit.plugin(paginateRest, conduct, throttling, markQueued);

type GitHubOctokitInstance = InstanceType<typeof GitHubOctokit>;

function refusalOf(
  rejection: Rejection,
): { status: number; headers: AnswerHeaders; message: string } | undefined {
  if (rejection.status === undefined) return undefined;

  return {
    status: rejection.status,
    headers: rejection.response?.headers ?? {},
    message: rejection.message ?? "",
  };
}

function graphqlErrors(rejection: Rejection): ReadonlyArray<unknown> {
  return (
    rejection.errors ??
    Option.match(Schema.decodeUnknownOption(ErroredData)(rejection.data), {
      onNone: () => [],
      onSome: (data) => data.errors,
    })
  );
}

function wordsOf(rejection: Rejection): string {
  const said = [
    ...graphqlErrors(rejection).flatMap((each) =>
      Option.match(Schema.decodeUnknownOption(SaidError)(each), {
        onNone: () => [],
        onSome: (error) => [error.message],
      }),
    ),
    ...Option.match(Schema.decodeUnknownOption(SaidRefusal)(rejection.response?.data), {
      onNone: () => [],
      onSome: refusalWords,
    }),
  ];

  return said.length > 0 ? said.join(" ") : (rejection.message ?? UNREAD_REJECTION.message ?? "");
}

function graphqlErrorTypes(rejection: Rejection): ReadonlyArray<string> {
  return graphqlErrors(rejection).flatMap((each) =>
    Option.match(Schema.decodeUnknownOption(TypedError)(each), {
      onNone: () => [],
      onSome: (error) => [error.type],
    }),
  );
}

function rateLimitRefusal(status: number, headers: AnswerHeaders, message: string): boolean {
  if (status === STATUS.TOO_MANY_REQUESTS) return true;

  if (status !== STATUS.FORBIDDEN) return false;

  return (
    headers["retry-after"] !== undefined ||
    String(headers["x-ratelimit-remaining"]) === "0" ||
    RATE_LIMIT_WORDS.test(message)
  );
}

function throttleReads(headers: AnswerHeaders, message: string): boolean {
  return SECONDARY_LIMIT_WORDS.test(message) || String(headers["x-ratelimit-remaining"]) === "0";
}

function retryAfterOf(headers: AnswerHeaders): Duration.Duration | undefined {
  const seconds = Number(headers["retry-after"]);

  return Number.isInteger(seconds) && seconds >= 0 ? Duration.seconds(seconds) : undefined;
}

function failureOf(rejection: Rejection, identity: GitHubIdentityKind, now: number): GitHubFailure {
  if (rejection.held !== undefined) {
    return new GitHubRateLimited({
      identity: rejection.held.identity,
      resetsAt: new Date(rejection.held.until),
    });
  }

  const types = graphqlErrorTypes(rejection);
  const message = wordsOf(rejection);

  if (types.includes(GRAPHQL_ERROR.RATE_LIMITED)) {
    return new GitHubRateLimited({ identity, resource: GRAPHQL_RESOURCE });
  }

  if (types.includes(GRAPHQL_ERROR.NOT_FOUND)) return new GitHubNotFound({ message });

  if (types.includes(GRAPHQL_ERROR.FORBIDDEN)) return new GitHubForbidden({ message });

  if (graphqlErrors(rejection).length > 0) return new GitHubRejected({ status: 200, message });
  const refusal = refusalOf(rejection);

  if (refusal === undefined) return new GitHubUnavailable({ message });
  const { status, headers } = refusal;

  if (rateLimitRefusal(status, headers, message)) {
    const reset = Number(headers["x-ratelimit-reset"]);
    const resource = headers["x-ratelimit-resource"];
    const exhausted = String(headers["x-ratelimit-remaining"]) === "0" && Number.isFinite(reset);
    const retryAfter = retryAfterOf(headers);

    const resetsAt = exhausted
      ? new Date(reset * 1000)
      : retryAfter === undefined
        ? undefined
        : new Date(now + Duration.toMillis(retryAfter));

    return new GitHubRateLimited({
      identity,
      resource: resource === undefined ? undefined : String(resource),
      resetsAt,
    });
  }

  if (status === STATUS.UNAUTHORIZED) return new GitHubUnauthorized({ message });

  if (status === STATUS.FORBIDDEN) {
    const sso = headers[SSO_HEADER];

    return new GitHubForbidden({ message, ...(sso !== undefined && { sso: String(sso) }) });
  }

  if (status === STATUS.NOT_FOUND) return new GitHubNotFound({ message });

  if (status >= STATUS.FIRST_SERVER_ERROR) return new GitHubUnavailable({ message });

  return new GitHubRejected({ status, message });
}

interface Identities {
  readonly app: IdentityState;
  readonly installations: Map<number, IdentityState>;
  readonly members: Map<string, IdentityState>;
}

function identityState(identity: GitHubIdentity, secondary?: HoldState): IdentityState {
  const own = holdStateOf(identity);

  return {
    identity,
    own,
    secondary: secondary ?? own,
    rate: undefined,
    kept: new Map(),
  };
}

function identitiesOf(): Identities {
  const everyInstallation = holdStateOf({ kind: RATE_SCOPE_KIND.EVERY_INSTALLATION });

  return {
    app: identityState({ kind: IDENTITY_KIND.APP }, everyInstallation),
    installations: new Map(),
    members: new Map(),
  };
}

function installationIdentity(identities: Identities, installationId: number): IdentityState {
  const known = identities.installations.get(installationId);

  if (known !== undefined) return known;

  const state = identityState(
    { kind: IDENTITY_KIND.INSTALLATION, installationId },
    identities.app.secondary,
  );

  identities.installations.set(installationId, state);

  return state;
}

function memberIdentity(identities: Identities, digest: string): IdentityState {
  const state =
    identities.members.get(digest) ?? identityState({ kind: IDENTITY_KIND.MEMBER, digest });

  identities.members.delete(digest);
  identities.members.set(digest, state);

  for (const oldest of identities.members.keys()) {
    if (identities.members.size <= MEMBERS_KEPT) break;
    identities.members.delete(oldest);
  }

  return state;
}

function queueSpan(
  context: Context.Context<never>,
  identity: GitHubIdentityKind,
): CallOptions["enqueued"] {
  const run = Effect.runSyncWith(context);

  return () => {
    const span = run(
      Effect.makeSpan(QUEUE_SPAN.NAME, {
        attributes: { [QUEUE_SPAN.IDENTITY]: identity },
      }),
    );

    return () => span.end(run(Clock.currentTimeNanos), Exit.void);
  };
}

function mintingFor(grant: InstallationGrant): InstallationAuthOptions {
  const minting: InstallationAuthOptions = {
    type: "installation",
    installationId: grant.installationId,
  };

  if (grant.repositoryIds !== undefined) minting.repositoryIds = [...grant.repositoryIds];

  if (grant.repositoryNames !== undefined) minting.repositoryNames = [...grant.repositoryNames];

  if (grant.permissions !== undefined) minting.permissions = { ...grant.permissions };

  return minting;
}

async function minted(app: GitHubOctokitInstance, grant: InstallationGrant, refresh = false) {
  return Schema.decodeUnknownSync(MintedToken)(await app.auth({ ...mintingFor(grant), refresh }));
}

function installationAuth(app: GitHubOctokitInstance, grant: InstallationGrant) {
  const authenticate = () => minted(app, grant);

  const hook = async (request: RequestInterface, endpoint: EndpointOptions) => {
    const { token } = await authenticate();

    return request({
      ...endpoint,
      headers: { ...endpoint.headers, authorization: `token ${token}` },
    });
  };

  return () => Object.assign(authenticate, { hook });
}

const make = Effect.fnUntraced(function* (options: GitHubAppOptions) {
  const client = yield* HttpClient.HttpClient;
  const layerContext = yield* Effect.context<GitHubHoldStore>();
  const run = Effect.runPromiseWith(layerContext);
  const identities = identitiesOf();
  const global = new Bottleneck.Group({ maxConcurrent: 1 });

  const warn = (message: string) => {
    void run(Effect.logWarning("github: octokit", { message }));
  };

  const log = { debug: () => {}, info: () => {}, warn, error: warn };

  const conductFor = (state: IdentityState): Conduct => ({
    before: () =>
      run(heldUntil(state)).then((until) => {
        if (until !== undefined) throw new HeldRequest({ identity: state.identity.kind, until });
      }),
    answered: (headers) => run(answered(state, headers)),
    refused: (route, rejection) => {
      const refusal = refusalOf(rejection);

      if (refusal === undefined) return Promise.resolve();
      recordRate(state, refusal.headers);
      const { status, headers, message } = refusal;

      if (!rateLimitRefusal(status, headers, message) || throttleReads(headers, message)) {
        return Promise.resolve();
      }

      return run(refused(state, state.secondary, retryAfterOf(headers), route));
    },
  });

  const throttleFor = (state: IdentityState): ThrottlingOptions => {
    const throttle: ThrottlingOptions & { global: Bottleneck.Group } = {
      id: JSON.stringify(state.identity),
      global,
      onRateLimit: (retryAfter, endpoint) =>
        run(refused(state, state.own, Duration.seconds(retryAfter), endpoint)).then(() => false),
      onSecondaryRateLimit: (retryAfter, endpoint) =>
        run(refused(state, state.secondary, Duration.seconds(retryAfter), endpoint)).then(
          () => false,
        ),
    };

    if (options.throttleGroups?.write !== undefined) throttle.write = options.throttleGroups.write;

    if (options.throttleGroups?.search !== undefined)
      throttle.search = options.throttleGroups.search;

    if (options.throttleGroups?.notifications !== undefined) {
      throttle.notifications = options.throttleGroups.notifications;
    }

    return throttle;
  };

  const octokitFor = (state: IdentityState, auth: Pick<OctokitOptions, "auth" | "authStrategy">) =>
    new GitHubOctokit({
      ...auth,
      userAgent: options.userAgent,
      request: { fetch: githubFetch(client, layerContext, state.kept) },
      log,
      conduct: conductFor(state),
      throttle: throttleFor(state),
    });

  const sent = <A>(
    kept: Kept,
    identity: GitHubIdentityKind,
    send: (request: CallOptions) => Promise<A>,
  ) =>
    Effect.flatMap(Effect.context<never>(), (context) =>
      Effect.tryPromise({
        try: (signal) =>
          send({
            fetch: githubFetch(client, context, kept),
            signal,
            enqueued: queueSpan(context, identity),
          }),
        catch: (error) => Option.getOrElse(decodeRejection(error), () => UNREAD_REJECTION),
      }).pipe(
        Effect.catch((rejection) =>
          Effect.gen(function* () {
            const failure = failureOf(rejection, identity, yield* Clock.currentTimeMillis);

            const limitedByGitHub =
              rejection.held === undefined && Predicate.isTagged(failure, "GitHubRateLimited");

            if (limitedByGitHub && options.onRateLimited !== undefined) {
              yield* options.onRateLimited;
            }

            return yield* Effect.fail(failure);
          }),
        ),
      ),
    );

  const called = <A>(state: IdentityState, send: (request: CallOptions) => Promise<A>) =>
    sent(state.kept, state.identity.kind, send);

  const clientFor = (state: IdentityState, octokit: GitHubOctokitInstance): GitHubClient => ({
    request: <R extends keyof Endpoints>(
      route: R,
      parameters?: Endpoints[R]["parameters"] & GitHubRequestOptions,
    ) =>
      called(state, (request) => {
        // SAFETY: Octokit's `request` answers `Endpoints[R]["response"]` for a route of its table, with that route's parameters; its conditional overload cannot see that through the generic `R`.
        const send = octokit.request as (
          route: R,
          parameters: Endpoints[R]["parameters"] & {
            readonly headers?: GitHubRequestOptions["headers"];
            readonly request: CallOptions;
          },
        ) => Promise<Endpoints[R]["response"]>;

        const { parseSuccessResponseBody, ...named } = parameters ?? {};

        return send(route, {
          ...named,
          request:
            parseSuccessResponseBody === false ? { ...request, parseSuccessResponseBody } : request,
        });
      }),
    paginate: (route, parameters, { maxPages, enough }) =>
      Effect.flatMap(
        called(state, async (request) => {
          const items: Array<GitHubPageItem<typeof route>> = [];
          let pages = 0;

          // SAFETY: handed a request method, the paginator reads its parameters as that method's endpoint options (`request.endpoint(parameters)`), and answers every page's data as the listing's one array of items, a wrapped page's included; its typing reads the parameters off the method's last overload, a route string, and the route's own types cannot be seen through the generic `R`.
          const iterate = octokit.paginate.iterator as (
            requestMethod: RequestInterface,
            firstPage: EndpointOptions,
          ) => AsyncIterable<PageOf<GitHubPageItem<typeof route>>>;

          // SAFETY: a route's parameters are the request parameters Octokit merges into its endpoint; its index signature cannot be seen through the generic `R`.
          const firstPage = octokit.request.endpoint.merge(route, parameters as RequestParameters);

          const listing = iterate(octokit.request.defaults({ request }), firstPage);

          for await (const page of listing) {
            items.push(...page.data);
            pages += 1;

            if (enough?.(items, pages) === true) return { items, ended: true };

            if (pages >= maxPages) {
              return { items, ended: !NEXT_PAGE.test(String(page.headers.link ?? "")) };
            }
          }

          return { items, ended: true };
        }),
        ({ items, ended }) =>
          ended
            ? Effect.succeed(items)
            : Effect.fail(
                new GitHubUnreadable({ message: `the listing ran past ${maxPages} pages` }),
              ),
      ),
    graphql: (document, variables, schema) =>
      Effect.flatMap(
        called(state, (request) => octokit.graphql<unknown>(document, { ...variables, request })),
        (data) =>
          Effect.mapError(
            Schema.decodeUnknownEffect(schema)(data),
            (error) => new GitHubUnreadable({ message: error.message }),
          ),
      ),
    graphqlPartial: (document, variables, schema) =>
      Effect.flatMap(
        called(state, (request) =>
          octokit.graphql<unknown>(document, { ...variables, request }).then(
            (data) => ({ data, errors: NO_GRAPHQL_ERRORS }),
            (error) => {
              const rejection = Option.getOrElse(decodeRejection(error), () => UNREAD_REJECTION);
              const errors = graphqlErrors(rejection);
              const limited = graphqlErrorTypes(rejection).includes(GRAPHQL_ERROR.RATE_LIMITED);

              if (errors.length === 0 || limited || rejection.status !== undefined) throw error;

              return { data: rejection.data, errors };
            },
          ),
        ),
        ({ data, errors }) =>
          Effect.mapError(
            Effect.all({
              data:
                data === undefined || data === null
                  ? Effect.succeed(undefined)
                  : Schema.decodeUnknownEffect(schema)(data),
              errors: Schema.decodeUnknownEffect(Schema.Array(PartialError))(errors),
            }),
            (error) => new GitHubUnreadable({ message: error.message }),
          ),
      ),
  });

  const oauthOctokit = new Octokit({ userAgent: options.userAgent, log });

  const oauth = (credentials: GitHubOAuthClient): GitHubOAuth => {
    const clientSecret = Redacted.value(credentials.clientSecret);

    const tokenEndpoint = (parameters: Readonly<Record<string, string>>) =>
      sent(new Map(), IDENTITY_KIND.APP, (request) =>
        oauthOctokit.request(OAUTH_TOKEN_ROUTE, {
          baseUrl: OAUTH_BASE_URL,
          headers: { accept: "application/json" },
          client_id: credentials.clientId,
          client_secret: clientSecret,
          ...parameters,
          request,
        }),
      );

    return {
      exchangeCode: (flow) =>
        tokenEndpoint({
          code: flow.code,
          redirect_uri: flow.redirectUrl,
          code_verifier: flow.codeVerifier,
        }),
      refreshToken: (refreshToken) =>
        tokenEndpoint({
          grant_type: REFRESH_GRANT,
          refresh_token: Redacted.value(refreshToken),
        }),
      revoke: (token, part) =>
        Effect.asVoid(
          sent(new Map(), IDENTITY_KIND.APP, (request) => {
            const parameters = {
              client_id: credentials.clientId,
              access_token: Redacted.value(token),
              headers: {
                authorization: `basic ${btoa(`${credentials.clientId}:${clientSecret}`)}`,
              },
              request,
            };

            return part === AUTHORIZATION_PART.TOKEN
              ? oauthOctokit.request("DELETE /applications/{client_id}/token", parameters)
              : oauthOctokit.request("DELETE /applications/{client_id}/grant", parameters);
          }),
        ),
    };
  };

  const appOctokit = octokitFor(identities.app, {
    authStrategy: createAppAuth,
    auth: { appId: options.appId, privateKey: Redacted.value(options.privateKey) },
  });

  return GitHub.of({
    asApp: clientFor(identities.app, appOctokit),
    asInstallation: (grant) => {
      const state = installationIdentity(identities, grant.installationId);

      return clientFor(
        state,
        octokitFor(state, { authStrategy: installationAuth(appOctokit, grant) }),
      );
    },
    installationToken: (grant, { minimumLifetime } = {}) =>
      Effect.gen(function* () {
        const cached = yield* called(identities.app, () => minted(appOctokit, grant));
        const now = yield* Clock.currentTimeMillis;
        const least = minimumLifetime === undefined ? 0 : Duration.toMillis(minimumLifetime);

        const token =
          Date.parse(cached.expiresAt) - now >= least
            ? cached
            : yield* called(identities.app, () => minted(appOctokit, grant, true));

        return { token: Redacted.make(token.token), expiresAt: new Date(token.expiresAt) };
      }),
    asMember: (token) => {
      const digest = createHash("sha256").update(Redacted.value(token)).digest("hex");
      const state = memberIdentity(identities, digest);

      return clientFor(state, octokitFor(state, { auth: Redacted.value(token) }));
    },
    oauth,
  });
});

export class GitHub extends Context.Service<
  GitHub,
  {
    readonly asApp: GitHubClient;
    readonly asInstallation: (grant: InstallationGrant) => GitHubClient;
    readonly asMember: (token: Redacted.Redacted<string>) => GitHubClient;
    readonly installationToken: (
      grant: InstallationGrant,
      options?: { readonly minimumLifetime?: Duration.Duration },
    ) => Effect.Effect<InstallationToken, GitHubFailure>;
    readonly oauth: (client: GitHubOAuthClient) => GitHubOAuth;
  }
>()("@repo/github/GitHub") {
  static readonly layer = (
    options: GitHubAppOptions,
  ): Layer.Layer<GitHub, never, HttpClient.HttpClient | GitHubHoldStore> =>
    Layer.effect(GitHub, make(options));
}
