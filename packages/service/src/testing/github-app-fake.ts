import { generateKeyPairSync, randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { noteGitHubRepositories } from "@repo/database/models/github-repositories";
import { saveGitHubToken } from "@repo/database/models/github-token-store";
import { parseKeyRing, sealGitHubToken } from "@repo/database/models/provider-key-seal";
import { account } from "@repo/database/schemas/auth";
import { githubInstallation } from "@repo/database/schemas/github-installation";
import { workspaceRepository } from "@repo/database/schemas/workspace-repository";
import { openAccount } from "@repo/database/testing";
import { GITHUB_REPOSITORY_SELECTION } from "@repo/features/github-repositories-wire";
import { SOCIAL_PROVIDER } from "@repo/features/sign-in-provider";
import { type GitHubHold, GitHubHoldStore, type GitHubRateScope } from "@repo/github";
import { fakeHttpClient, fakeHttpClientLayer } from "@repo/wire/testing";
import { symmetricEncrypt } from "better-auth/crypto";
import Bottleneck from "bottleneck";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Redacted, Result } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import {
  GitHubApp,
  type GitHubAppSettings,
  GitHubAppThrottle,
  type GitHubBearer,
} from "../github/github-app.js";
import { linkInstallation } from "../github/github-installations.js";

export const GITHUB_FIXTURE = {
  HOUR_MS: 60 * 60 * 1000,
  APP_ID: "4242",
  SLUG: "luke",
  CLIENT_ID: "Iv1.fixture-client-id",
  CLIENT_SECRET: "fixture-client-secret",
  SESSION_SECRET: "fixture-session-secret-of-enough-length",
} as const;

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

export const GITHUB_APP_SETTINGS: GitHubAppSettings = {
  appId: GITHUB_FIXTURE.APP_ID,
  slug: GITHUB_FIXTURE.SLUG,
  clientId: GITHUB_FIXTURE.CLIENT_ID,
  clientSecret: Redacted.make(GITHUB_FIXTURE.CLIENT_SECRET),
  privateKey: Redacted.make(privateKey.export({ type: "pkcs1", format: "pem" }).toString()),
  sessionSecret: Redacted.make(GITHUB_FIXTURE.SESSION_SECRET),
};

const TOKEN_SCHEME = /^(?:token|bearer) /iu;

export interface SentToGitHub {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: string;
  readonly signal?: AbortSignal;
  readonly at: number;
}

export interface FakeGitHub {
  readonly layer: Layer.Layer<GitHubApp | HttpClient.HttpClient>;
  readonly sent: SentToGitHub[];
  readonly respond: (url: string, init: RequestInit) => Promise<Response>;
}

const FIXTURE_HOLDS = Layer.sync(GitHubHoldStore, () => {
  const holds = new Map<string, GitHubHold>();
  const keyOf = (scope: GitHubRateScope) => JSON.stringify(scope);

  return GitHubHoldStore.of({
    read: (scope) => Effect.sync(() => holds.get(keyOf(scope))),
    hold: (scope, now, waits, forgottenBefore) =>
      Effect.sync(() => {
        const standing = holds.get(keyOf(scope));
        const holding = standing !== undefined && standing.heldUntil > now;
        const forgotten = standing === undefined || standing.heldUntil < forgottenBefore;
        const strikes = holding ? standing.strikes : forgotten ? 1 : standing.strikes + 1;
        const wait = waits[Math.min(strikes, waits.length) - 1] ?? waits[0];
        const until = Math.max(standing?.heldUntil.getTime() ?? 0, now.getTime() + wait);
        const hold = { heldUntil: new Date(until), strikes };
        holds.set(keyOf(scope), hold);

        return hold;
      }),
    lift: (scope, now) =>
      Effect.sync(() => {
        const standing = holds.get(keyOf(scope));

        if (standing !== undefined && standing.heldUntil <= now) holds.delete(keyOf(scope));
      }),
  });
});

const FIXTURE_THROTTLE = Layer.sync(GitHubAppThrottle, () => ({
  write: new Bottleneck.Group({ maxConcurrent: 1 }),
  search: new Bottleneck.Group({ maxConcurrent: 1 }),
  notifications: new Bottleneck.Group({ maxConcurrent: 1 }),
}));

export function fixtureGitHubApp(
  ...app: Parameters<typeof GitHubApp.layer>
): Layer.Layer<GitHubApp, never, HttpClient.HttpClient> {
  return GitHubApp.layer(...app).pipe(Layer.provide(Layer.merge(FIXTURE_HOLDS, FIXTURE_THROTTLE)));
}

export const fixtureBearer = (
  token: Redacted.Redacted,
): Effect.Effect<GitHubBearer, never, GitHubApp> =>
  Effect.flatMap(GitHubApp, (app) => Effect.orDie(app.memberBearer(token)));

const GITHUB_APP_LAYER = fixtureGitHubApp(GITHUB_APP_SETTINGS);

const GITHUB_FIXTURE_TOKEN_RING = Redacted.make(`1:${Buffer.alloc(32, 7).toString("base64")}`);

export const GITHUB_APP_WITH_TOKENS = fixtureGitHubApp(
  GITHUB_APP_SETTINGS,
  [],
  GITHUB_FIXTURE_TOKEN_RING,
);

export const GITHUB_FIXTURE_MEMBER = {
  TOKEN: "ghp_fixture_member_token",
  LOGIN: "octo-member",
  ID: "4242",
} as const;

export const GITHUB_FIXTURE_INSTALLATION_TOKEN = "ghs_fixture_installation_token";

function listingTokenOf(installationId: number): string {
  return `ghs_fixture_listing_${installationId}`;
}

const METADATA_TOKEN_PREFIX = "ghs_fixture_metadata_";

function metadataTokenOf(installationId: number): string {
  return `${METADATA_TOKEN_PREFIX}${installationId}`;
}

function metadataAlone(permissions: Readonly<Record<string, string>> | undefined): boolean {
  const asked = Object.entries(permissions ?? {});

  return asked.length === 1 && asked[0]?.[0] === "metadata" && asked[0]?.[1] === "read";
}

export function handedRepositoryMint(sent: SentToGitHub): boolean {
  if (!sent.url.endsWith("/access_tokens")) return false;

  const asked: { repositories?: unknown; permissions?: Record<string, string> } = JSON.parse(
    sent.body,
  );

  return asked.repositories !== undefined && !metadataAlone(asked.permissions);
}

export function onRepositoryToken(sent: SentToGitHub): boolean {
  const bearer = sent.headers.get("authorization");

  return (
    bearer === `Bearer ${GITHUB_FIXTURE_INSTALLATION_TOKEN}` ||
    (bearer?.startsWith(`Bearer ${METADATA_TOKEN_PREFIX}`) ?? false)
  );
}

function givenRepository(installation: InstallationFixture, owner: string, name: string) {
  return installation.repositories.find(
    (one) =>
      one.owner.toLowerCase() === owner.toLowerCase() &&
      one.name.toLowerCase() === name.toLowerCase(),
  );
}

export const GITHUB_FIXTURE_AUTHORIZED_TOKEN = "ghu_fixture_authorized";

export const GITHUB_FIXTURE_REFUSED_CODE = "refused-code";

export interface UserFixture {
  readonly id: number;
  readonly login: string;
  readonly name?: string | null;
}

export const GITHUB_FIXTURE_BOT: UserFixture = {
  id: 90_001,
  login: `${GITHUB_FIXTURE.SLUG}[bot]`,
  name: null,
};

export interface GitHubPeople {
  readonly bot?: UserFixture | null;
}

export const NO_GITHUB: Layer.Layer<GitHubApp | HttpClient.HttpClient> = Layer.suspend(
  () =>
    fakeGitHub(() => {
      throw new Error("this test reaches no GitHub");
    }).layer,
);

export function overNoGitHub(
  app: Layer.Layer<GitHubApp, never, HttpClient.HttpClient>,
): Layer.Layer<GitHubApp> {
  return Layer.provide(
    app,
    fakeHttpClientLayer(() => {
      throw new Error("this test reaches no GitHub");
    }),
  );
}

export function fakeGitHub(
  answer: (sent: SentToGitHub) => Response | Promise<Response>,
  app: Layer.Layer<GitHubApp, never, HttpClient.HttpClient> = GITHUB_APP_LAYER,
): FakeGitHub {
  const sent: SentToGitHub[] = [];
  let clock: Clock.Clock | undefined;

  const respond = async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    const authorization = headers.get("authorization");

    const scheme = authorization === null ? null : TOKEN_SCHEME.exec(authorization);

    if (authorization !== null && scheme !== null) {
      headers.set("authorization", `Bearer ${authorization.slice(scheme[0].length)}`);
    }

    const request: SentToGitHub = {
      url,
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? "" : await new Response(init.body).text(),
      ...(init.signal && { signal: init.signal }),
      at: clock?.currentTimeMillisUnsafe() ?? Date.now(),
    };

    sent.push(request);

    return answer(request);
  };

  const http = Layer.effect(
    HttpClient.HttpClient,
    Effect.clockWith((testClock) =>
      Effect.sync(() => {
        clock = testClock;

        return fakeHttpClient(respond);
      }),
    ),
  );

  return { layer: Layer.provideMerge(Layer.fresh(app), http), sent, respond };
}

export interface RepositoryFixture {
  readonly owner: string;
  readonly name: string;
  readonly updatedAt?: string;
  readonly pushedAt?: string;
  readonly private?: boolean;
  readonly defaultBranch?: string;
}

export interface InstallationFixture {
  readonly id: number;
  readonly login: string;
  readonly accountId?: number;
  readonly accountType?: "User" | "Organization";
  readonly repositories: readonly RepositoryFixture[];
  readonly permissions?: Readonly<Record<string, string>>;
  readonly repositorySelection?: "all" | "selected";
  readonly suspendedAt?: string;
}

const FIXTURE_INSTALLATION_PERMISSIONS = {
  contents: "write",
  issues: "write",
  metadata: "read",
  pull_requests: "write",
} as const;

export function repositoryIdOf(fixture: RepositoryFixture): number {
  let hash = 2_166_136_261;

  for (const char of `${fixture.owner}/${fixture.name}`.toLowerCase()) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16_777_619) >>> 0;
  }

  return 1_000 + (hash % 1_000_000_000);
}

function repositoryJson(fixture: RepositoryFixture) {
  return {
    id: repositoryIdOf(fixture),
    name: fixture.name,
    full_name: `${fixture.owner}/${fixture.name}`,
    owner: { login: fixture.owner, type: "User" },
    private: fixture.private ?? false,
    default_branch: fixture.defaultBranch ?? "main",
    updated_at: fixture.updatedAt ?? "2026-10-01T00:00:00Z",
    pushed_at: fixture.pushedAt ?? fixture.updatedAt ?? "2026-10-01T00:00:00Z",
    html_url: `https://github.com/${fixture.owner}/${fixture.name}`,
  };
}

export function memberRepositoryJson(fixture: RepositoryFixture, push: boolean) {
  return { ...repositoryJson(fixture), permissions: { admin: false, push, pull: true } };
}

function pageOf(url: string) {
  const query = new URL(url).searchParams;

  return { page: Number(query.get("page") ?? 1), perPage: Number(query.get("per_page") ?? 100) };
}

function sliceOf<A>(items: readonly A[], url: string): readonly A[] {
  const { page, perPage } = pageOf(url);

  return items.slice((page - 1) * perPage, page * perPage);
}

function nextPageOf(url: string): ResponseInit {
  const next = new URL(url);
  next.searchParams.set("page", String(pageOf(url).page + 1));

  return { headers: { link: `<${next.toString()}>; rel="next"` } };
}

interface ListingPage {
  readonly total_count: number;
}

function pagedJson<Page extends ListingPage>(body: Page, url: string): Response {
  const { page, perPage } = pageOf(url);

  return page * perPage >= body.total_count
    ? Response.json(body)
    : Response.json(body, nextPageOf(url));
}

const INSTALLATION = /^\/app\/installations\/(\d+)$/u;
const INSTALLATION_ACCESS_TOKENS = /^\/app\/installations\/(\d+)\/access_tokens$/u;
const APP_TOKEN = /^\/applications\/[^/]+\/token$/u;
const TOKEN_ENDPOINT = "https://github.com/login/oauth/access_token";
const USER_BY_LOGIN = /^\/users\/([^/]+)$/u;
const REPOSITORY = /^\/repos\/([^/]+)\/([^/]+)$/u;

function userJson(fixture: UserFixture) {
  return {
    login: fixture.login,
    id: fixture.id,
    type: fixture.login.endsWith("[bot]") ? "Bot" : "User",
    name: fixture.name ?? null,
    html_url: `https://github.com/${fixture.login}`,
  };
}

export type RepositoryScript = (
  sent: SentToGitHub,
) => Response | undefined | Promise<Response | undefined>;

function installationJson(installation: InstallationFixture) {
  return {
    id: installation.id,
    account: {
      login: installation.login,
      id: installation.accountId ?? 50_000 + installation.id,
      type: installation.accountType ?? "User",
    },
    repository_selection: installation.repositorySelection ?? GITHUB_REPOSITORY_SELECTION.SELECTED,
    permissions: installation.permissions ?? FIXTURE_INSTALLATION_PERMISSIONS,
    app_id: Number(GITHUB_FIXTURE.APP_ID),
    suspended_at: installation.suspendedAt ?? null,
  };
}

export function githubReaching(
  installations: readonly InstallationFixture[],
  app: Layer.Layer<GitHubApp, never, HttpClient.HttpClient> = GITHUB_APP_LAYER,
  people: GitHubPeople = {},
  repository: RepositoryScript = () => undefined,
): FakeGitHub {
  const bot = people.bot === undefined ? GITHUB_FIXTURE_BOT : people.bot;
  const notFound = () => Response.json({ message: "Not Found" }, { status: 404 });

  return fakeGitHub(async (sent) => {
    if (sent.url === TOKEN_ENDPOINT) {
      const asked: { readonly code?: string } = JSON.parse(sent.body);

      if (asked.code === undefined) return new Response(null, { status: 503 });

      return asked.code === GITHUB_FIXTURE_REFUSED_CODE
        ? Response.json({ error: "bad_verification_code" })
        : Response.json({
            access_token: GITHUB_FIXTURE_AUTHORIZED_TOKEN,
            expires_in: 8 * 60 * 60,
            refresh_token: "ghr_fixture_authorized",
            refresh_token_expires_in: 184 * 24 * 60 * 60,
            token_type: "bearer",
            scope: "",
          });
    }

    const { pathname } = new URL(sent.url);
    const scripted = await repository(sent);

    if (scripted !== undefined) return scripted;

    if (APP_TOKEN.test(pathname) && sent.method === "DELETE") {
      return new Response(null, { status: 204 });
    }

    const byLogin = USER_BY_LOGIN.exec(pathname);

    if (byLogin !== null) {
      return bot !== null && decodeURIComponent(byLogin[1] ?? "") === bot.login
        ? Response.json(userJson(bot))
        : notFound();
    }

    const named = INSTALLATION.exec(pathname);

    if (named !== null) {
      const installation = installations.find((candidate) => String(candidate.id) === named[1]);

      return installation === undefined
        ? notFound()
        : Response.json(installationJson(installation));
    }

    const minting = INSTALLATION_ACCESS_TOKENS.exec(pathname);

    if (minting !== null) {
      const installation = installations.find((candidate) => String(candidate.id) === minting[1]);

      if (installation === undefined) return notFound();

      if (installation.suspendedAt !== undefined) {
        return Response.json({ message: "This installation has been suspended" }, { status: 403 });
      }

      const asked: {
        repositories?: readonly string[];
        permissions?: Record<string, string>;
      } = JSON.parse(sent.body);

      const granted = installation.permissions ?? FIXTURE_INSTALLATION_PERMISSIONS;

      if (Object.keys(asked.permissions ?? {}).some((permission) => !(permission in granted))) {
        return Response.json(
          { message: "The permissions requested are not granted to this installation." },
          { status: 422 },
        );
      }

      const forRepositories = asked.repositories !== undefined;

      const named = asked.repositories ?? [];

      const ungiven = named.some(
        (name) =>
          !installation.repositories.some((one) => one.name.toLowerCase() === name.toLowerCase()),
      );

      if (ungiven) {
        return Response.json(
          {
            message:
              "There is at least one repository that does not exist or is not accessible to the parent installation.",
          },
          { status: 422 },
        );
      }

      const token = !forRepositories
        ? listingTokenOf(installation.id)
        : metadataAlone(asked.permissions)
          ? metadataTokenOf(installation.id)
          : GITHUB_FIXTURE_INSTALLATION_TOKEN;

      return Response.json(
        {
          token,
          expires_at: new Date(sent.at + GITHUB_FIXTURE.HOUR_MS).toISOString(),
          repository_selection: GITHUB_REPOSITORY_SELECTION.SELECTED,
        },
        { status: 201 },
      );
    }

    if (
      pathname === "/user" &&
      sent.headers.get("authorization") === `Bearer ${GITHUB_FIXTURE_AUTHORIZED_TOKEN}`
    ) {
      return Response.json(
        userJson({ id: Number(GITHUB_FIXTURE_MEMBER.ID), login: GITHUB_FIXTURE_MEMBER.LOGIN }),
      );
    }

    if (pathname === "/user/installations") {
      return pagedJson(
        {
          total_count: installations.length,
          installations: sliceOf(installations, sent.url).map(installationJson),
        },
        sent.url,
      );
    }

    const repositoryPath = REPOSITORY.exec(pathname);

    if (repositoryPath !== null) {
      const bearer = sent.headers.get("authorization");

      const installation = installations.find(
        (candidate) => bearer === `Bearer ${metadataTokenOf(candidate.id)}`,
      );

      const given =
        installation === undefined
          ? undefined
          : givenRepository(
              installation,
              decodeURIComponent(repositoryPath[1] ?? ""),
              decodeURIComponent(repositoryPath[2] ?? ""),
            );

      return given === undefined ? notFound() : Response.json(repositoryJson(given));
    }

    if (pathname === "/installation/repositories") {
      const bearer = sent.headers.get("authorization");

      const installation = installations.find(
        (candidate) => bearer === `Bearer ${listingTokenOf(candidate.id)}`,
      );

      if (installation === undefined) {
        return Response.json({ message: "Bad credentials" }, { status: 401 });
      }

      return pagedJson(
        {
          total_count: installation.repositories.length,
          repository_selection: GITHUB_REPOSITORY_SELECTION.SELECTED,
          repositories: sliceOf(installation.repositories, sent.url).map(repositoryJson),
        },
        sent.url,
      );
    }

    return notFound();
  }, app);
}

const linkWorkspaceGitHub = (organizationId: string, installation: InstallationFixture) =>
  linkInstallation(organizationId, {
    installationId: installation.id,
    accountId: installation.accountId ?? 50_000 + installation.id,
    accountLogin: installation.login,
    accountType: installation.accountType ?? "User",
    suspended: installation.suspendedAt !== undefined,
  });

export const connectWorkspaceGitHub = (organizationId: string, installation: InstallationFixture) =>
  Effect.gen(function* () {
    const linked = yield* linkWorkspaceGitHub(organizationId, installation);

    if (installation.repositories.length === 0) return linked;

    const granted = installation.repositories.map((one) => ({
      id: repositoryIdOf(one),
      fullName: `${one.owner}/${one.name}`,
      updatedAt: new Date(one.updatedAt ?? "2026-10-01T00:00:00Z"),
    }));

    yield* noteGitHubRepositories(granted);

    yield* Database.use((db) =>
      db
        .insert(workspaceRepository)
        .values(
          granted.map(({ id }) => ({
            organizationId,
            githubRepositoryId: id,
            appCheckedAt: new Date(0),
          })),
        )
        .onConflictDoUpdate({
          target: [workspaceRepository.organizationId, workspaceRepository.githubRepositoryId],
          set: { appCheckedAt: new Date(0) },
        }),
    );

    yield* Database.use((db) =>
      db
        .update(githubInstallation)
        .set({ appChecksCarriedAt: new Date(0) })
        .where(eq(githubInstallation.installationId, installation.id)),
    );

    return linked;
  });

const sealed = (token: string): Effect.Effect<string> =>
  Effect.promise(() => symmetricEncrypt({ key: GITHUB_FIXTURE.SESSION_SECRET, data: token }));

export interface GitHubAccountRow {
  readonly accessToken: string;
  readonly refreshToken: string | null;
  readonly accessTokenExpiresAt: Date | null;
  readonly refreshTokenExpiresAt: Date | null;
}

export const standingGithubRow = (now: number): GitHubAccountRow => ({
  accessToken: "ghu_standing",
  refreshToken: "ghr_standing",
  accessTokenExpiresAt: new Date(now + 7 * GITHUB_FIXTURE.HOUR_MS),
  refreshTokenExpiresAt: new Date(now + 170 * 24 * GITHUB_FIXTURE.HOUR_MS),
});

export const openGithubUser = (standing?: GitHubAccountRow) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    yield* signInWithGitHub(userId, standing);

    return userId;
  });

const signInWithGitHub = (userId: string, standing?: GitHubAccountRow) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const now = yield* Clock.currentTimeMillis;
    const row = standing ?? standingGithubRow(now);
    yield* db.insert(account).values({
      id: `account-${randomUUID()}`,
      accountId: GITHUB_FIXTURE_MEMBER.ID,
      providerId: SOCIAL_PROVIDER.GITHUB,
      userId,
      accessToken: yield* sealed(row.accessToken),
      refreshToken: row.refreshToken === null ? null : yield* sealed(row.refreshToken),
      accessTokenExpiresAt: row.accessTokenExpiresAt,
      refreshTokenExpiresAt: row.refreshTokenExpiresAt,
      scope: "",
      updatedAt: new Date(now - GITHUB_FIXTURE.HOUR_MS),
    });
  });

export const openTokenMember = (options: { readonly token?: string } = {}) =>
  Effect.gen(function* () {
    const userId = yield* openGithubUser();
    const ring = parseKeyRing(GITHUB_FIXTURE_TOKEN_RING);

    if (Result.isFailure(ring)) return yield* Effect.die(ring.failure);
    const token = Redacted.make(options.token ?? GITHUB_FIXTURE_MEMBER.TOKEN);
    const now = yield* Clock.currentTimeMillis;
    yield* saveGitHubToken(
      yield* memberDb(userId),
      sealGitHubToken(ring.success, userId, token),
      {
        hint: "ghp_…oken",
        githubUserId: GITHUB_FIXTURE_MEMBER.ID,
        githubLogin: GITHUB_FIXTURE_MEMBER.LOGIN,
        expiresAt: null,
      },
      new Date(now),
    );

    return userId;
  });
