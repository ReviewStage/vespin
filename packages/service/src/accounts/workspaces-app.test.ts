import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { Redis } from "@repo/database/core/redis";
import { registerDevice } from "@repo/database/models/device-store";
import type { HostWorkspaceSeedKey } from "@repo/database/models/host-workspace-seeds";
import { checkedAppRepositoryIds } from "@repo/database/models/workspace-repositories";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import { account, invitation, member, organization, user } from "@repo/database/schemas/auth";
import { workspaceExperiment } from "@repo/database/schemas/workspace-experiment";
import { DEVICE_LAYOUT, joinWorkspace, openAgentOnOwnTask } from "@repo/database/testing";
import { GITHUB_INSTALL_STATUS, HOSTED_SERVICE_PATH } from "@repo/features";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { orderedLiveParts } from "@repo/features/live-read";
import { SOCIAL_PROVIDER } from "@repo/features/sign-in-provider";
import {
  invitationOfferAnswerSchema,
  WORKSPACE_INVITE_REFUSAL,
  workspaceInvitationAnswerSchema,
  workspaceInvitationsAnswerSchema,
  workspaceInviteBatchAnswerSchema,
} from "@repo/features/workspace-invitation-wire";
import { pendingInvitationsOf, WORKSPACE_INVITATIONS_READ } from "@repo/features/workspace-live";
import {
  WORKSPACE_ROLE,
  type Workspace,
  workspaceAnswerSchema,
  workspaceGithubConnectAnswerSchema,
  workspaceGithubMoveAnswerSchema,
  workspaceMembersAnswerSchema,
  workspaceOfSlug,
  workspacesAnswerSchema,
} from "@repo/features/workspace-wire";
import { EXPERIMENT, RETIRED_WORKSPACE_EXPERIMENT } from "@repo/settings";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { and, eq } from "drizzle-orm";
import {
  Cause,
  Clock,
  ConfigProvider,
  type Context,
  Effect,
  Layer,
  Logger,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { NativeAgentSessions, type NativeSessions } from "../agents/coder-host/runtime-sessions.js";
import { HostSeedBuilds } from "../agents/host-workspace-seed.js";
import { SESSION_RESET_OUTCOME } from "../agents/sessions/agent-sessions.js";
import { recordingProductAnalytics, SERVER_EVENT } from "../events/server-events.js";
import { GitHubApp } from "../github/github-app.js";
import { githubInstallApp } from "../github/github-install-app.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import { workspaceInvitationsRead } from "../live/reads/workspace-invitations.js";
import type { WebServices } from "../runtime.js";
import { openedPagePolicy, SANDBOXED_PAGE } from "../testing/content-policy.js";
import {
  type FakeGitHub,
  GITHUB_FIXTURE_AUTHORIZED_TOKEN,
  GITHUB_FIXTURE_MEMBER,
  GITHUB_FIXTURE_REFUSED_CODE,
  githubReaching,
  openGithubUser,
} from "../testing/github-app-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { CONNECTOR_ASKED_NOTHING, integrationConnectOf } from "../testing/integration-connect.js";
import { openWorkspacePlugin } from "../testing/workspace-plugin.js";
import { INVITATION_MAIL_ENVIRONMENT, invitationMailFromEnvironment } from "./invitation-mail.js";
import { workspaceGithubProcedures } from "./workspace-github-procedures.js";
import {
  type WorkspaceInvitationsProcedureSeams,
  workspaceInvitationsProcedures,
} from "./workspace-invitations-procedures.js";
import { WORKSPACE_LOGO_ROUTE, workspaceLogoApp } from "./workspace-logo.js";
import { workspacesApp } from "./workspaces-app.js";
import { workspacesProcedures } from "./workspaces-procedures.js";

const ANALYTICS = recordingProductAnalytics();

const LOGGED: string[] = [];

const LOG_RECORDER = Logger.layer([
  Logger.make(({ message, cause }) => {
    LOGGED.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`);
  }),
]);

const countedProperties = (userId: string, name: string) =>
  ANALYTICS.recorded
    .filter((event) => event.userId === userId && event.name === name)
    .map((event) => event.properties);

const SEEDS_ASKED: HostWorkspaceSeedKey[] = [];

const RECORDED_SEED_BUILDS = Layer.succeed(HostSeedBuilds, {
  started: (key) => Effect.sync(() => void SEEDS_ASKED.push(key)),
});

const RESETS: { readonly account: string; readonly sessionId: string }[] = [];

const RECORDED_RESETS = Layer.succeed(NativeAgentSessions, {
  sessions: (_runtime, account) =>
    Option.some(
      Effect.succeed(
        // SAFETY: a delete only resets a session here, and any other call fails the test.
        new Proxy<Partial<NativeSessions>>(
          {
            reset: (sessionId: string) =>
              Effect.sync(() => {
                RESETS.push({ account, sessionId });

                return { outcome: SESSION_RESET_OUTCOME.RESET } as const;
              }),
          },
          {
            get: (target, key) =>
              key === "reset" ? target.reset : () => assert.fail(`a delete asked ${String(key)}`),
          },
        ) as NativeSessions,
      ),
    ),
});

const REVOKED: string[] = [];

const RECORDED_REVOKES = integrationConnectOf(() => ({
  ...CONNECTOR_ASKED_NOTHING,
  revoke: (subject: string) => Effect.sync(() => void REVOKED.push(subject)),
}));

const RESEND = recordingHttpClient(() => jsonResponse({ id: "email-1" }));

const INVITE_FROM = "Invites <invites@app.test>";

const INVITATION_MAIL = invitationMailFromEnvironment.pipe(
  Layer.provide(
    Layer.merge(
      RESEND.layer,
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({
          [INVITATION_MAIL_ENVIRONMENT.RESEND_API_KEY]: "re_test",
          [INVITATION_MAIL_ENVIRONMENT.FROM]: INVITE_FROM,
        }),
      ),
    ),
  ),
);

const ORIGIN = "https://app.test";
const INSTALL_ADDRESS = "https://github.com/apps/luke/installations/new";
const LANDING = "/github-installed?status=";

const ACME = { id: 31_001, login: "acme", accountType: "Organization", repositories: [] } as const;

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
  readonly location: string | null;
}

const openGithubAccount = (name: string) =>
  Effect.gen(function* () {
    const userId = yield* openGithubUser();
    yield* Database.use((db) => db.update(user).set({ name }).where(eq(user.id, userId)));

    return userId;
  });

const openGoogleAccount = (name: string) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Database.use((db) =>
      db.insert(user).values({ id: userId, name, email: `${userId}@app.test` }),
    );

    return userId;
  });

const githubRows = Database.use((db) =>
  db
    .select({ userId: account.userId, accountId: account.accountId, login: account.login })
    .from(account)
    .where(eq(account.providerId, SOCIAL_PROVIDER.GITHUB)),
);

interface SessionSeams {
  readonly resolveSessionUserId: WorkspaceInvitationsProcedureSeams["resolveSessionUserId"];
}

const NO_SESSION: SessionSeams = {
  resolveSessionUserId: () => Effect.succeed(Option.none()),
};

const bearerUserId = (incoming: Request) =>
  Effect.succeed(
    Option.fromNullishOr(incoming.headers.get("authorization")?.replace(/^Bearer /u, "")),
  );

const HOSTED_PATHS: ReadonlySet<string> = new Set([
  HOSTED_SERVICE_PATH.WORKSPACE_GITHUB_CONNECT,
  HOSTED_SERVICE_PATH.WORKSPACE_GITHUB_DISCONNECT,
  HOSTED_SERVICE_PATH.WORKSPACE_GITHUB_MOVE,
  HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS,
  HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS_BATCH,
  HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS_CANCEL,
  HOSTED_SERVICE_PATH.WORKSPACES_INVITATION_OFFER,
  HOSTED_SERVICE_PATH.WORKSPACES,
  HOSTED_SERVICE_PATH.WORKSPACES_RENAME,
  HOSTED_SERVICE_PATH.WORKSPACES_PHOTO_SET,
  HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS,
  HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS_REMOVE,
  HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS_ROLE,
  HOSTED_SERVICE_PATH.WORKSPACES_TRANSFER,
  HOSTED_SERVICE_PATH.WORKSPACES_LEAVE,
  HOSTED_SERVICE_PATH.WORKSPACES_DELETE,
  HOSTED_SERVICE_PATH.WORKSPACES_SLUG_SET,
  HOSTED_SERVICE_PATH.WORKSPACES_EXPERIMENT_SET,
]);

const answered = <A>(
  seams: WorkspaceSeams,
  github: FakeGitHub,
  request: Request,
  session: SessionSeams,
  read: (response: Response) => Promise<A>,
) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Redis, yield* Redis),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      github.layer,
      ANALYTICS.layer,
      INVITATION_MAIL,
      RECORDED_RESETS,
      RECORDED_SEED_BUILDS,
      RECORDED_REVOKES,
      LOG_RECORDER,
    );

    if (HOSTED_PATHS.has(new URL(request.url).pathname)) {
      const context = yield* Effect.context<never>().pipe(Effect.provide(services));

      const procedures = hostedFetchAsClient({
        workspaceGithub: workspaceGithubProcedures({ resolveUserId: bearerUserId }),
        workspaceInvitations: workspaceInvitationsProcedures({
          resolveUserId: bearerUserId,
          resolveSessionUserId: session.resolveSessionUserId,
        }),
        workspaces: workspacesProcedures({ resolveUserId: bearerUserId, workspaces: seams }),
      });

      // SAFETY: the procedures yield the database, the clock, GitHub and the analytics alone, which is all a test provides of the web runtime's services.
      const response = yield* Effect.promise(() =>
        procedures(request, context as Context.Context<WebServices>),
      );

      return yield* Effect.promise(() => read(response));
    }

    const routes = Layer.mergeAll(
      workspacesApp({ resolveUserId: bearerUserId }),
      workspaceLogoApp(),
      githubInstallApp({ resolveSessionUserId: session.resolveSessionUserId }),
    );

    const { handler, dispose } = HttpRouter.toWebHandler(
      routes.pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    const response = yield* Effect.promise(() => handler(request));
    const result = yield* Effect.promise(() => read(response));
    yield* Effect.promise(() => dispose());

    return result;
  });

const send = (
  seams: WorkspaceSeams,
  github: FakeGitHub,
  request: Request,
  session: SessionSeams = NO_SESSION,
) =>
  answered(seams, github, request, session, async (response): Promise<Answer> => {
    const text = await response.text();
    // SAFETY: the groups answer JSON or a redirect; the test compares the body as the wire value it is.
    const body = (text === "" ? undefined : JSON.parse(text)) as WireBoundaryInput;

    return { status: response.status, body, location: response.headers.get("location") };
  });

function bearerRequest(path: string, userId: string | undefined, body?: WireBoundaryInput) {
  const headers = new Headers();

  if (userId !== undefined) headers.set("authorization", `Bearer ${userId}`);
  const init: RequestInit = { method: "GET", headers };

  if (body !== undefined) {
    init.method = "POST";
    init.body = JSON.stringify(body);
    headers.set("content-type", "application/json");
  }

  return new Request(new URL(path, ORIGIN), init);
}

function setupRequest(query: Record<string, string>) {
  const search = new URLSearchParams(query);

  return new Request(new URL(`${HOSTED_SERVICE_PATH.GITHUB_INSTALLED}?${search}`, ORIGIN), {
    redirect: "manual",
  });
}

function readAs<A>(
  answered: Pick<Answer, "status" | "body">,
  schema: Schema.Codec<A, unknown>,
  status: number,
): A {
  assert.equal(answered.status, status);
  const read = readEither(schema)(unparsedWire(answered.body));

  if (Result.isFailure(read)) return assert.fail(`not the wire's: ${read.failure.refusal}`);

  return read.success;
}

const workspacesOf = (seams: WorkspaceSeams, github: FakeGitHub, userId: string) =>
  Effect.map(
    send(seams, github, bearerRequest(HOSTED_SERVICE_PATH.WORKSPACES, userId)),
    (answered) => readAs(answered, workspacesAnswerSchema, HOSTED_HTTP_STATUS.OK).workspaces,
  );

const createAs = (seams: WorkspaceSeams, github: FakeGitHub, userId: string, name: string) =>
  Effect.map(
    send(seams, github, bearerRequest(HOSTED_SERVICE_PATH.WORKSPACES, userId, { name })),
    (answered) => readAs(answered, workspaceAnswerSchema, HOSTED_HTTP_STATUS.CREATED).workspace,
  );

const connectState = (
  seams: WorkspaceSeams,
  github: FakeGitHub,
  userId: string,
  workspaceId: string,
) =>
  Effect.gen(function* () {
    const answered = yield* send(
      seams,
      github,
      bearerRequest(HOSTED_SERVICE_PATH.WORKSPACE_GITHUB_CONNECT, userId, { workspaceId }),
    );

    const { url } = readAs(answered, workspaceGithubConnectAnswerSchema, HOSTED_HTTP_STATUS.OK);
    assert.equal(url.split("?")[0], INSTALL_ADDRESS);

    return new URL(url).searchParams.get("state") ?? assert.fail("no state on the install address");
  });

const ONE_TIME_CODE = "one-time-code";

interface SignedInBrowser {
  readonly cookie: string;
  readonly session: SessionSeams;
}

const landedAt = (
  seams: WorkspaceSeams,
  github: FakeGitHub,
  query: Record<string, string>,
  code: string | null = ONE_TIME_CODE,
  browser?: SignedInBrowser,
) =>
  Effect.gen(function* () {
    const setup = yield* send(seams, github, setupRequest(query));
    assert.equal(setup.status, 303);
    const location = setup.location ?? assert.fail("the Setup URL sent the browser nowhere");

    if (location.startsWith(LANDING)) return location.replace(LANDING, "");
    const authorize = new URL(location);
    assert.equal(
      `${authorize.origin}${authorize.pathname}`,
      "https://github.com/login/oauth/authorize",
    );
    const callback = new URL(authorize.searchParams.get("redirect_uri") ?? "");
    assert.equal(
      callback.toString(),
      `${ORIGIN}${HOSTED_SERVICE_PATH.GITHUB_INSTALLED_AUTHORIZED}`,
    );

    if (code !== null) callback.searchParams.set("code", code);
    callback.searchParams.set("state", authorize.searchParams.get("state") ?? "");
    const headers = new Headers();

    if (browser !== undefined) headers.set("cookie", browser.cookie);

    const returned = yield* send(
      seams,
      github,
      new Request(callback, { redirect: "manual", headers }),
      browser?.session,
    );

    assert.equal(returned.status, 303);

    return returned.location?.replace(LANDING, "");
  });

function githubOf(workspaces: readonly Workspace[], workspaceId: string) {
  return workspaces.find((workspace) => workspace.id === workspaceId)?.github;
}

it.effect("a request without a bearer is refused and makes no workspace", () =>
  Effect.gen(function* () {
    const { seams, database } = yield* openWorkspacePlugin;
    yield* Effect.gen(function* () {
      yield* openGithubAccount("Ada Lovelace");

      const answered = yield* send(
        seams,
        githubReaching([]),
        bearerRequest(HOSTED_SERVICE_PATH.WORKSPACES, undefined),
      );

      assert.deepEqual(
        { status: answered.status, body: answered.body },
        {
          status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
          body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
        },
      );
      assert.deepEqual(
        yield* Database.use((db) => db.select({ id: organization.id }).from(organization)),
        [],
      );
    }).pipe(Effect.provide(database));
  }),
);

it.effect(
  "connect answers the App's install address with an intent for an owner or admin, and refuses a member and a stranger",
  () =>
    Effect.gen(function* () {
      const { api, seams, database } = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const linus = yield* openGithubAccount("Linus");
        const mallory = yield* openGithubAccount("Mallory");
        const github = githubReaching([]);
        const acme = yield* createAs(seams, github, ada, "Acme");

        for (const [userId, role] of [
          [grace, WORKSPACE_ROLE.ADMIN],
          [linus, WORKSPACE_ROLE.MEMBER],
        ] as const) {
          yield* Effect.promise(() =>
            api.addMember({ body: { userId, organizationId: acme.id, role } }),
          );
        }

        const connect = (userId: string) =>
          send(
            seams,
            github,
            bearerRequest(HOSTED_SERVICE_PATH.WORKSPACE_GITHUB_CONNECT, userId, {
              workspaceId: acme.id,
            }),
          );

        const owners = yield* connectState(seams, github, ada, acme.id);
        const admins = yield* connectState(seams, github, grace, acme.id);
        const members = yield* connect(linus);
        const strangers = yield* connect(mallory);

        assert.notEqual(owners, admins);
        assert.deepEqual(
          { status: members.status, body: members.body },
          { status: 403, body: { error: HOSTED_API_ERROR.NOT_PERMITTED } },
        );
        assert.deepEqual(
          { status: strangers.status, body: strangers.body },
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
      }).pipe(Effect.provide(database));
    }),
);

it.effect(
  "an install from a browser signed in to the installer links their GitHub to their account once, and never from a browser signed in to another or a GitHub another account holds",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      const { api, seams, database } = plugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGoogleAccount("Ada Lovelace");
        const grace = yield* openGoogleAccount("Grace Hopper");
        const github = githubReaching([ACME]);
        const acme = yield* createAs(seams, github, ada, "Acme");
        yield* Effect.promise(() =>
          api.addMember({
            body: { userId: grace, organizationId: acme.id, role: WORKSPACE_ROLE.ADMIN },
          }),
        );
        const session = { ...NO_SESSION, resolveSessionUserId: plugin.resolveSessionUserId };

        const browserOf = (userId: string) =>
          Effect.map(plugin.sessionCookieOf(userId), (cookie) => ({ cookie, session }));

        const install = (installer: string, browser: SignedInBrowser) =>
          Effect.flatMap(connectState(seams, github, installer, acme.id), (state) =>
            landedAt(
              seams,
              github,
              { installation_id: String(ACME.id), setup_action: "install", state },
              ONE_TIME_CODE,
              browser,
            ),
          );

        const elsewhere = yield* install(ada, yield* browserOf(grace));
        yield* install(ada, yield* browserOf(ada));
        yield* Database.use((db) =>
          db.update(account).set({ login: "renamed-since" }).where(eq(account.userId, ada)),
        );
        yield* install(ada, yield* browserOf(ada));
        yield* install(grace, yield* browserOf(grace));

        assert.equal(elsewhere, GITHUB_INSTALL_STATUS.CONNECTED);
        assert.deepEqual(yield* githubRows, [
          { userId: ada, accountId: GITHUB_FIXTURE_MEMBER.ID, login: GITHUB_FIXTURE_MEMBER.LOGIN },
        ]);

        const kept = yield* Effect.gen(function* () {
          const app = yield* GitHubApp;

          return yield* app.userToken(ada);
        }).pipe(Effect.provide(github.layer));

        assert.equal(Redacted.value(kept.token), GITHUB_FIXTURE_AUTHORIZED_TOKEN);
        assert.equal(github.sent.filter((sent) => sent.method === "DELETE").length, 2);
      }).pipe(Effect.provide(database));
    }),
);

it.effect(
  "an installation id the one-time-authorized user cannot see, a declined or refused authorization, an expired intent, a role lost meanwhile, and a request link nothing, and only the initiator's own browser is told the role was lost",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      const { api, seams, database } = plugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const github = githubReaching([ACME]);
        const acme = yield* createAs(seams, github, ada, "Acme");

        yield* Effect.promise(() =>
          api.addMember({
            body: { userId: grace, organizationId: acme.id, role: WORKSPACE_ROLE.ADMIN },
          }),
        );

        const forged = yield* landedAt(seams, github, {
          installation_id: "424242",
          setup_action: "install",
          state: yield* connectState(seams, github, ada, acme.id),
        });

        const declined = yield* landedAt(
          seams,
          github,
          {
            installation_id: String(ACME.id),
            setup_action: "install",
            state: yield* connectState(seams, github, ada, acme.id),
          },
          null,
        );

        const refused = yield* landedAt(
          seams,
          github,
          {
            installation_id: String(ACME.id),
            setup_action: "install",
            state: yield* connectState(seams, github, ada, acme.id),
          },
          GITHUB_FIXTURE_REFUSED_CODE,
        );

        const stale = yield* connectState(seams, github, ada, acme.id);
        yield* TestClock.adjust("2 hours");

        const expired = yield* landedAt(seams, github, {
          installation_id: String(ACME.id),
          setup_action: "install",
          state: stale,
        });

        const begunByAdmin = yield* connectState(seams, github, grace, acme.id);
        const begunByAdminAgain = yield* connectState(seams, github, grace, acme.id);

        yield* Database.use((db) =>
          db
            .update(member)
            .set({ role: WORKSPACE_ROLE.MEMBER })
            .where(and(eq(member.organizationId, acme.id), eq(member.userId, grace))),
        );

        const demotedElsewhere = yield* landedAt(seams, github, {
          installation_id: String(ACME.id),
          setup_action: "install",
          state: begunByAdmin,
        });

        const demotedSignedIn = yield* landedAt(
          seams,
          github,
          { installation_id: String(ACME.id), setup_action: "install", state: begunByAdminAgain },
          ONE_TIME_CODE,
          {
            cookie: yield* plugin.sessionCookieOf(grace),
            session: { ...NO_SESSION, resolveSessionUserId: plugin.resolveSessionUserId },
          },
        );

        const requested = yield* landedAt(seams, github, {
          setup_action: "request",
          state: yield* connectState(seams, github, ada, acme.id),
        });

        assert.equal(forged, GITHUB_INSTALL_STATUS.NOT_FOUND);
        assert.equal(declined, GITHUB_INSTALL_STATUS.NOT_FOUND);
        assert.equal(refused, GITHUB_INSTALL_STATUS.NOT_FOUND);
        assert.equal(expired, GITHUB_INSTALL_STATUS.EXPIRED);
        assert.equal(demotedElsewhere, GITHUB_INSTALL_STATUS.EXPIRED);
        assert.equal(demotedSignedIn, GITHUB_INSTALL_STATUS.NOT_PERMITTED);
        assert.equal(requested, GITHUB_INSTALL_STATUS.REQUESTED);
        assert.equal(githubOf(yield* workspacesOf(seams, github, ada), acme.id), null);
      }).pipe(Effect.provide(database));
    }),
);

it.effect(
  "a request for an organization owner's approval stands on its workspace until an installation connects, and an expired, unknown, or demoted one records nothing",
  () =>
    Effect.gen(function* () {
      const { api, seams, database } = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const github = githubReaching([ACME]);
        const acme = yield* createAs(seams, github, ada, "Acme");
        const labs = yield* createAs(seams, github, ada, "Acme Labs");

        yield* Effect.promise(() =>
          api.addMember({
            body: { userId: grace, organizationId: acme.id, role: WORKSPACE_ROLE.ADMIN },
          }),
        );

        const request = (state: string) =>
          landedAt(seams, github, { setup_action: "request", state });

        const requestedAt = Effect.map(workspacesOf(seams, github, ada), (workspaces) => ({
          acme: workspaces.find(({ id }) => id === acme.id)?.githubApprovalRequestedAt,
          labs: workspaces.find(({ id }) => id === labs.id)?.githubApprovalRequestedAt,
        }));

        const stale = yield* connectState(seams, github, ada, acme.id);
        yield* TestClock.adjust("2 hours");
        const expired = yield* request(stale);
        const unknown = yield* request("never-issued");
        const begunByAdmin = yield* connectState(seams, github, grace, acme.id);

        yield* Database.use((db) =>
          db
            .update(member)
            .set({ role: WORKSPACE_ROLE.MEMBER })
            .where(and(eq(member.organizationId, acme.id), eq(member.userId, grace))),
        );

        const demoted = yield* request(begunByAdmin);
        const refused = yield* requestedAt;
        const state = yield* connectState(seams, github, ada, acme.id);
        const requested = yield* request(state);
        const replayed = yield* request(state);
        const pending = yield* requestedAt;

        const connected = yield* landedAt(seams, github, {
          installation_id: String(ACME.id),
          setup_action: "install",
          state: yield* connectState(seams, github, ada, acme.id),
        });

        const cleared = yield* requestedAt;

        assert.equal(expired, GITHUB_INSTALL_STATUS.EXPIRED);
        assert.equal(unknown, GITHUB_INSTALL_STATUS.EXPIRED);
        assert.equal(demoted, GITHUB_INSTALL_STATUS.EXPIRED);
        assert.deepEqual(refused, { acme: undefined, labs: undefined });
        assert.equal(requested, GITHUB_INSTALL_STATUS.REQUESTED);
        assert.equal(replayed, GITHUB_INSTALL_STATUS.EXPIRED);
        assert.deepEqual(pending, { acme: 7_200_000, labs: undefined });
        assert.equal(connected, GITHUB_INSTALL_STATUS.CONNECTED);
        assert.deepEqual(cleared, { acme: undefined, labs: undefined });
      }).pipe(Effect.provide(database));
    }),
);

it.effect(
  "an installation connected to one workspace is refused when the caller does not manage it, and moves when they manage both",
  () =>
    Effect.gen(function* () {
      const { seams, database } = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const github = githubReaching([ACME]);
        const first = yield* createAs(seams, github, ada, "Acme");
        const second = yield* createAs(seams, github, ada, "Acme Labs");
        const other = yield* createAs(seams, github, grace, "Hopper");

        const connectTo = (userId: string, workspaceId: string) =>
          Effect.flatMap(connectState(seams, github, userId, workspaceId), (state) =>
            landedAt(seams, github, {
              installation_id: String(ACME.id),
              setup_action: "install",
              state,
            }),
          );

        const linked = yield* connectTo(ada, first.id);
        const refused = yield* connectTo(grace, other.id);

        expect(linked).toBe(GITHUB_INSTALL_STATUS.CONNECTED);
        expect(refused).toBe(GITHUB_INSTALL_STATUS.ALREADY_CONNECTED);

        const moved = yield* connectTo(ada, second.id);
        expect(moved).toBe(GITHUB_INSTALL_STATUS.CONNECTED);
        expect(countedProperties(ada, SERVER_EVENT.GITHUB_APP_INSTALL)).toEqual([{}]);
        const workspaces = yield* workspacesOf(seams, github, ada);
        expect(githubOf(workspaces, first.id)).toBe(null);
        expect(githubOf(workspaces, second.id)).toEqual({ login: "acme", active: true });
      }).pipe(Effect.provide(database));
    }),
);

it.effect(
  "moving a workspace's GitHub installation requires managing both workspaces and updates both",
  () =>
    Effect.gen(function* () {
      const { seams, database } = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const github = githubReaching([ACME]);
        const source = yield* createAs(seams, github, ada, "Personal");
        const target = yield* createAs(seams, github, ada, "Acme");
        const graceWorkspace = yield* createAs(seams, github, grace, "Hopper");
        yield* joinWorkspace(source.id, grace, WORKSPACE_ROLE.MEMBER);

        const state = yield* connectState(seams, github, ada, source.id);

        const linked = yield* landedAt(seams, github, {
          installation_id: String(ACME.id),
          setup_action: "install",
          state,
        });

        expect(linked).toBe(GITHUB_INSTALL_STATUS.CONNECTED);

        const refused = yield* send(
          seams,
          github,
          bearerRequest(HOSTED_SERVICE_PATH.WORKSPACE_GITHUB_MOVE, grace, {
            workspaceId: graceWorkspace.id,
            sourceWorkspaceId: source.id,
          }),
        );

        expect(refused.status).toBe(HOSTED_HTTP_STATUS.FORBIDDEN);

        const moved = yield* send(
          seams,
          github,
          bearerRequest(HOSTED_SERVICE_PATH.WORKSPACE_GITHUB_MOVE, ada, {
            workspaceId: target.id,
            sourceWorkspaceId: source.id,
          }),
        );

        const { workspaceId } = readAs(
          moved,
          workspaceGithubMoveAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        );

        expect(workspaceId).toBe(target.id);

        const workspaces = yield* workspacesOf(seams, github, ada);
        expect(githubOf(workspaces, source.id)).toBe(null);
        expect(githubOf(workspaces, target.id)).toEqual({ login: "acme", active: true });
      }).pipe(Effect.provide(database));
    }),
);

it.effect(
  "a workspace's first installation checks every repository it grants and builds its Mac's seed",
  () =>
    Effect.gen(function* () {
      const { seams, database } = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");

        const github = githubReaching([
          {
            ...ACME,
            repositories: [
              { owner: "acme", name: "ledger", pushedAt: "2026-11-01T00:00:00Z" },
              { owner: "acme", name: "relay", pushedAt: "2026-12-01T00:00:00Z" },
              { owner: "acme", name: "atlas", pushedAt: "2026-10-01T00:00:00Z" },
            ],
          },
        ]);

        const workspace = yield* createAs(seams, github, ada, "Acme");
        const deviceId = randomUUID();
        yield* registerDevice(ada, {
          id: deviceId,
          name: "Studio",
          ...DEVICE_LAYOUT,
          capabilities: [DEVICE_CAPABILITY.VM_SEEDS],
        });
        yield* openAgentOnOwnTask(ada, workspace.id);
        const state = yield* connectState(seams, github, ada, workspace.id);

        const linked = yield* landedAt(seams, github, {
          installation_id: String(ACME.id),
          setup_action: "install",
          state,
        });

        assert.equal(linked, GITHUB_INSTALL_STATUS.CONNECTED);
        expect((yield* checkedAppRepositoryIds(workspace.id)).size).toBe(3);
        expect(SEEDS_ASKED).toEqual([{ userId: ada, deviceId, organizationId: workspace.id }]);
      }).pipe(Effect.provide(database));
    }),
);

type WorkspacePluginApi = Effect.Success<typeof openWorkspacePlugin>["api"];

const NO_GITHUB_TO_READ = githubReaching([]);

const membersAt = (workspaceId: string) =>
  `${HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS}?${new URLSearchParams({ workspaceId })}`;

const readMembers = (seams: WorkspaceSeams, userId: string, path: string) =>
  Effect.map(send(seams, NO_GITHUB_TO_READ, bearerRequest(path, userId)), ({ status, body }) => ({
    status,
    body,
  }));

const refusedAs = (status: number, error: string) => ({ status, body: { error } });

type WorkspacePlugin = Effect.Success<typeof openWorkspacePlugin>;

const postedAs = (plugin: WorkspacePlugin, userId: string, path: string, body: WireBoundaryInput) =>
  Effect.map(
    send(plugin.seams, NO_GITHUB_TO_READ, bearerRequest(path, userId, body), plugin),
    ({ status, body: answered }) => ({ status, body: answered }),
  );

const removing = (plugin: WorkspacePlugin, userId: string, workspaceId: string, removed: string) =>
  postedAs(plugin, userId, HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS_REMOVE, {
    workspaceId,
    userId: removed,
  });

const deleting = (plugin: WorkspacePlugin, userId: string, workspaceId: string) =>
  postedAs(plugin, userId, HOSTED_SERVICE_PATH.WORKSPACES_DELETE, { workspaceId });

const leaving = (plugin: WorkspacePlugin, userId: string, workspaceId: string) =>
  postedAs(plugin, userId, HOSTED_SERVICE_PATH.WORKSPACES_LEAVE, { workspaceId });

const renaming = (plugin: WorkspacePlugin, userId: string, workspaceId: string, name: string) =>
  postedAs(plugin, userId, HOSTED_SERVICE_PATH.WORKSPACES_RENAME, { workspaceId, name });

const settingSlug = (plugin: WorkspacePlugin, userId: string, workspaceId: string, slug: string) =>
  Effect.map(
    send(
      plugin.seams,
      NO_GITHUB_TO_READ,
      bearerRequest(HOSTED_SERVICE_PATH.WORKSPACES_SLUG_SET, userId, { workspaceId, slug }),
      plugin,
    ),
    ({ status, body }) => ({ status, body }),
  );

const settingExperiment = (
  plugin: WorkspacePlugin,
  userId: string,
  workspaceId: string,
  experiment: string,
  on: boolean,
) =>
  Effect.map(
    send(
      plugin.seams,
      NO_GITHUB_TO_READ,
      bearerRequest(HOSTED_SERVICE_PATH.WORKSPACES_EXPERIMENT_SET, userId, {
        workspaceId,
        experiment,
        on,
      }),
      plugin,
    ),
    ({ status, body }) => ({ status, body }),
  );

const settingPhoto = (
  plugin: WorkspacePlugin,
  userId: string,
  workspaceId: string,
  photo: string | null,
) => postedAs(plugin, userId, HOSTED_SERVICE_PATH.WORKSPACES_PHOTO_SET, { workspaceId, photo });

const invitationsAt = (workspaceId: string) =>
  `${HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS}?${new URLSearchParams({ workspaceId })}`;

const readUnderToken = (plugin: WorkspacePlugin, userId: string, path: string) =>
  Effect.map(
    send(plugin.seams, NO_GITHUB_TO_READ, bearerRequest(path, userId), plugin),
    ({ status, body }) => ({ status, body }),
  );

const readInSession = (plugin: WorkspacePlugin, userId: string, path: string) =>
  Effect.gen(function* () {
    const sessionBearer = yield* plugin.sessionBearerOf(userId);

    const { status, body } = yield* send(
      plugin.seams,
      NO_GITHUB_TO_READ,
      bearerRequest(path, sessionBearer),
      plugin,
    );

    return { status, body };
  });

const inviting = (
  plugin: WorkspacePlugin,
  userId: string,
  workspaceId: string,
  email: string,
  role = "member",
) =>
  postedAs(plugin, userId, HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS, {
    workspaceId,
    email,
    role,
  });

const logoOf = (organizationId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ logo: organization.logo })
        .from(organization)
        .where(eq(organization.id, organizationId)),
    ),
    ([row]) => (row ?? assert.fail(`no organization ${organizationId}`)).logo,
  );

const organizationOf = (organizationId: string) =>
  Effect.map(
    Database.use((db) =>
      db
        .select({ name: organization.name, slug: organization.slug })
        .from(organization)
        .where(eq(organization.id, organizationId)),
    ),
    ([row]) => row ?? assert.fail(`no organization ${organizationId}`),
  );

const membersOf = (organizationId: string) =>
  Database.use((db) =>
    db
      .select({ userId: member.userId, role: member.role })
      .from(member)
      .where(eq(member.organizationId, organizationId))
      .orderBy(member.role, member.userId),
  );

const openTeam = (
  api: WorkspacePluginApi,
  ownerId: string,
  teammates: readonly { readonly userId: string; readonly role: "admin" | "member" }[],
) =>
  Effect.gen(function* () {
    const made = yield* Effect.promise(() =>
      api.createOrganization({ body: { name: "Acme", slug: `acme-${ownerId}`, userId: ownerId } }),
    );

    for (const teammate of teammates) {
      yield* Effect.promise(() =>
        api.addMember({
          body: { userId: teammate.userId, organizationId: made.id, role: teammate.role },
        }),
      );
    }

    return made.id;
  });

it.effect(
  "an account outside the workspace, or naming no workspace, reads none of its members",
  () =>
    Effect.gen(function* () {
      const { api, seams, database } = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const mallory = yield* openGithubAccount("Mallory");
        const acme = yield* openTeam(api, ada, []);

        const outsider = yield* readMembers(seams, mallory, membersAt(acme));
        const nowhere = yield* readMembers(seams, ada, membersAt("org-nowhere"));
        const unnamed = yield* readMembers(seams, ada, HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS);

        const notFound = refusedAs(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
        assert.deepEqual(outsider, notFound);
        assert.deepEqual(nowhere, notFound);
        assert.deepEqual(
          unnamed,
          refusedAs(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
      }).pipe(Effect.provide(database));
    }),
);

const photoAt = (workspaceId: string) =>
  `/api/workspaces/photo?${new URLSearchParams({ id: workspaceId })}`;

const readPhoto = (seams: WorkspaceSeams, userId: string | undefined, workspaceId: string) =>
  answered(
    seams,
    NO_GITHUB_TO_READ,
    bearerRequest(photoAt(workspaceId), userId),
    NO_SESSION,
    async (response) => ({
      status: response.status,
      contentType: response.headers.get("content-type"),
      nosniff: response.headers.get("x-content-type-options"),
      cacheControl: response.headers.get("cache-control"),
      resourcePolicy: response.headers.get("cross-origin-resource-policy"),
      policy: openedPagePolicy(response.headers),
      base64: Buffer.from(await response.arrayBuffer()).toString("base64"),
    }),
  );

it.effect(
  "a workspace's photo is served as its bytes under its type to a member, and is not found to anyone else or where there is none",
  () =>
    Effect.gen(function* () {
      const { api, seams, database } = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const mallory = yield* openGithubAccount("Mallory");
        const acme = yield* openTeam(api, ada, [{ userId: grace, role: "member" }]);
        const png = "iVBORw0KGgo=";

        const keepLogo = (logo: string | null) =>
          Database.use((db) =>
            db.update(organization).set({ logo }).where(eq(organization.id, acme)),
          );

        yield* keepLogo(`data:image/png;base64,${png}`);

        const member = yield* readPhoto(seams, grace, acme);
        const outsider = yield* readPhoto(seams, mallory, acme);
        const anonymous = yield* readPhoto(seams, undefined, acme);
        yield* keepLogo("https://example.test/acme.png");
        const notAPhoto = yield* readPhoto(seams, ada, acme);
        yield* keepLogo(null);
        const none = yield* readPhoto(seams, ada, acme);

        assert.deepEqual(member, {
          status: HOSTED_HTTP_STATUS.OK,
          contentType: "image/png",
          nosniff: "nosniff",
          cacheControl: "private, no-store",
          resourcePolicy: "same-origin",
          policy: SANDBOXED_PAGE,
          base64: png,
        });
        assert.equal(outsider.status, HOSTED_HTTP_STATUS.NOT_FOUND);
        assert.equal(anonymous.status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
        assert.equal(notAPhoto.status, HOSTED_HTTP_STATUS.NOT_FOUND);
        assert.equal(none.status, HOSTED_HTTP_STATUS.NOT_FOUND);

        const refusal = yield* send(
          seams,
          NO_GITHUB_TO_READ,
          bearerRequest(photoAt(acme), mallory),
        );

        assert.deepEqual(refusal.body, { error: HOSTED_API_ERROR.NOT_FOUND });
      }).pipe(Effect.provide(database));
    }),
);

it.effect(
  "a member cannot remove another, an admin cannot remove the owner, and an admin removes a member",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      const { api, seams, database } = plugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const alan = yield* openGithubAccount("Alan Turing");

        const acme = yield* openTeam(api, ada, [
          { userId: grace, role: "admin" },
          { userId: alan, role: "member" },
        ]);

        const byMember = yield* removing(plugin, alan, acme, grace);
        const ofOwner = yield* removing(plugin, grace, acme, ada);
        const byAdmin = yield* removing(plugin, grace, acme, alan);

        const notPermitted = refusedAs(
          HOSTED_HTTP_STATUS.FORBIDDEN,
          HOSTED_API_ERROR.NOT_PERMITTED,
        );

        assert.deepEqual(byMember, notPermitted);
        assert.deepEqual(ofOwner, notPermitted);
        assert.deepEqual(byAdmin, {
          status: HOSTED_HTTP_STATUS.OK,
          body: {
            members: [
              { userId: ada, name: "Ada Lovelace", email: `${ada}@app.test`, role: "owner" },
              { userId: grace, name: "Grace Hopper", email: `${grace}@app.test`, role: "admin" },
            ],
          },
        });
        assert.deepEqual(
          yield* readMembers(seams, alan, membersAt(acme)),
          refusedAs(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }).pipe(Effect.provide(database));
    }),
);

it.effect(
  "only its owner deletes a workspace, and never an account's first: an admin, a member, and an account outside it are refused, and it stands",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const alan = yield* openGithubAccount("Alan Turing");
        const linus = yield* openGithubAccount("Linus Torvalds");

        const acme = yield* openTeam(plugin.api, ada, [
          { userId: grace, role: "admin" },
          { userId: alan, role: "member" },
        ]);

        const personal = Option.getOrThrow(yield* ensurePersonalWorkspace(ada, plugin.seams));

        const notPermitted = refusedAs(
          HOSTED_HTTP_STATUS.FORBIDDEN,
          HOSTED_API_ERROR.NOT_PERMITTED,
        );

        assert.deepEqual(yield* deleting(plugin, grace, acme), notPermitted);
        assert.deepEqual(yield* deleting(plugin, alan, acme), notPermitted);
        assert.deepEqual(
          yield* deleting(plugin, linus, acme),
          refusedAs(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(yield* deleting(plugin, ada, personal), notPermitted);
        assert.equal((yield* membersOf(acme)).length, 3);
        assert.equal((yield* membersOf(personal)).length, 1);
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect(
  "an owner of another workspace is refused every member, invitation, and lifecycle write on this one as not found, and nothing moves",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const mallory = yield* openGithubAccount("Mallory Moriarty");
        const acme = yield* openTeam(plugin.api, ada, [{ userId: grace, role: "admin" }]);
        yield* openTeam(plugin.api, mallory, []);

        const pending = readAs(
          yield* inviting(plugin, ada, acme, "alan@example.com"),
          workspaceInvitationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
        ).invitation;

        const before = {
          workspace: yield* organizationOf(acme),
          members: yield* membersOf(acme),
          invitations: yield* readUnderToken(plugin, ada, invitationsAt(acme)),
        };

        const asked: readonly (readonly [string, WireBoundaryInput])[] = [
          [HOSTED_SERVICE_PATH.WORKSPACES_RENAME, { workspaceId: acme, name: "Moriarty Inc" }],
          [HOSTED_SERVICE_PATH.WORKSPACES_PHOTO_SET, { workspaceId: acme, photo: null }],
          [HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS_REMOVE, { workspaceId: acme, userId: grace }],
          [
            HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS_ROLE,
            { workspaceId: acme, userId: grace, role: WORKSPACE_ROLE.MEMBER },
          ],
          [HOSTED_SERVICE_PATH.WORKSPACES_TRANSFER, { workspaceId: acme, userId: grace }],
          [HOSTED_SERVICE_PATH.WORKSPACES_LEAVE, { workspaceId: acme }],
          [HOSTED_SERVICE_PATH.WORKSPACES_DELETE, { workspaceId: acme }],
          [
            HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS,
            { workspaceId: acme, email: "eve@example.com", role: "member" },
          ],
          [
            HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS_CANCEL,
            { workspaceId: acme, invitationId: pending.id },
          ],
        ];

        const answers = [];

        for (const [path, body] of asked)
          answers.push(yield* postedAs(plugin, mallory, path, body));
        answers.push(yield* readUnderToken(plugin, mallory, invitationsAt(acme)));

        const notFound = refusedAs(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
        assert.deepEqual(
          answers,
          answers.map(() => notFound),
        );
        assert.deepEqual(
          {
            workspace: yield* organizationOf(acme),
            members: yield* membersOf(acme),
            invitations: yield* readUnderToken(plugin, ada, invitationsAt(acme)),
          },
          before,
        );
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect(
  "leaving a workspace revokes the leaver's grants in it, while another member's and another workspace's grants stand",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const acme = yield* openTeam(plugin.api, ada, [{ userId: grace, role: "member" }]);
        const other = Option.getOrThrow(yield* ensurePersonalWorkspace(grace, plugin.seams));

        const granted = (organizationId: string, userId: string, subject: string) =>
          Effect.andThen(
            beginIntegrationSignIn(
              { organizationId, userId },
              {
                provider: INTEGRATION_PROVIDER.LINEAR,
                connectionName: INTEGRATION_PROVIDER.LINEAR,
                connectSubject: subject,
              },
              `state-${subject}`,
            ),
            completeIntegrationSignIn(
              { organizationId, userId },
              INTEGRATION_PROVIDER.LINEAR,
              `state-${subject}`,
            ),
          );

        yield* granted(acme, ada, "ada-acme");
        yield* granted(other, grace, "grace-other");
        yield* granted(acme, grace, "grace-acme");
        REVOKED.length = 0;

        assert.equal((yield* leaving(plugin, grace, acme)).status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(REVOKED, ["grace-acme"]);
      }).pipe(Effect.provide(plugin.database));
    }),
);

const changingRole = (
  plugin: WorkspacePlugin,
  userId: string,
  workspaceId: string,
  changed: string,
  role: string,
) =>
  postedAs(plugin, userId, HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS_ROLE, {
    workspaceId,
    userId: changed,
    role,
  });

const transferring = (plugin: WorkspacePlugin, userId: string, workspaceId: string, heir: string) =>
  postedAs(plugin, userId, HOSTED_SERVICE_PATH.WORKSPACES_TRANSFER, {
    workspaceId,
    userId: heir,
  });

const rolesIn = (organizationId: string) =>
  Effect.map(membersOf(organizationId), (rows) =>
    Object.fromEntries(rows.map((row) => [row.userId, row.role])),
  );

const rolesAnswered = (answer: Pick<Answer, "status" | "body">) =>
  Object.fromEntries(
    readAs(answer, workspaceMembersAnswerSchema, HOSTED_HTTP_STATUS.OK).members.map((one) => [
      one.userId,
      one.role,
    ]),
  );

const ownerByHand = (organizationId: string, userId: string) =>
  Database.use((db) =>
    db
      .update(member)
      .set({ role: WORKSPACE_ROLE.OWNER })
      .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId))),
  );

it.effect(
  "the owner makes a member an admin and an admin a member, answered with the members, and an admin's or a member's change is refused",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const alan = yield* openGithubAccount("Alan Turing");

        const acme = yield* openTeam(plugin.api, ada, [
          { userId: grace, role: "admin" },
          { userId: alan, role: "member" },
        ]);

        const byAdmin = yield* changingRole(plugin, grace, acme, alan, WORKSPACE_ROLE.ADMIN);
        const byMember = yield* changingRole(plugin, alan, acme, grace, WORKSPACE_ROLE.MEMBER);
        const unchanged = yield* rolesIn(acme);

        const promoted = rolesAnswered(
          yield* changingRole(plugin, ada, acme, alan, WORKSPACE_ROLE.ADMIN),
        );

        const demoted = rolesAnswered(
          yield* changingRole(plugin, ada, acme, grace, WORKSPACE_ROLE.MEMBER),
        );

        const notPermitted = refusedAs(
          HOSTED_HTTP_STATUS.FORBIDDEN,
          HOSTED_API_ERROR.NOT_PERMITTED,
        );

        assert.deepEqual(byAdmin, notPermitted);
        assert.deepEqual(byMember, notPermitted);
        assert.deepEqual(unchanged, { [ada]: "owner", [grace]: "admin", [alan]: "member" });
        assert.deepEqual(promoted, { [ada]: "owner", [grace]: "admin", [alan]: "admin" });
        assert.deepEqual(demoted, { [ada]: "owner", [grace]: "member", [alan]: "admin" });
        assert.deepEqual(yield* rolesIn(acme), demoted);
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect(
  "a role change of the owner, of oneself, or to owner is refused, and one in a workspace the account is not in, or of an account not in it, is not found",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const alan = yield* openGithubAccount("Alan Turing");
        const mallory = yield* openGithubAccount("Mallory");

        const acme = yield* openTeam(plugin.api, ada, [
          { userId: grace, role: "admin" },
          { userId: alan, role: "member" },
        ]);

        yield* ownerByHand(acme, grace);

        const ofOwner = yield* changingRole(plugin, ada, acme, grace, WORKSPACE_ROLE.MEMBER);
        const ofSelf = yield* changingRole(plugin, ada, acme, ada, WORKSPACE_ROLE.ADMIN);
        const toOwner = yield* changingRole(plugin, ada, acme, alan, WORKSPACE_ROLE.OWNER);
        const byOutsider = yield* changingRole(plugin, mallory, acme, alan, WORKSPACE_ROLE.ADMIN);
        const ofOutsider = yield* changingRole(plugin, ada, acme, mallory, WORKSPACE_ROLE.ADMIN);

        const notPermitted = refusedAs(
          HOSTED_HTTP_STATUS.FORBIDDEN,
          HOSTED_API_ERROR.NOT_PERMITTED,
        );

        const notFound = refusedAs(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
        assert.deepEqual(ofOwner, notPermitted);
        assert.deepEqual(ofSelf, notPermitted);
        assert.deepEqual(
          toOwner,
          refusedAs(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.deepEqual(byOutsider, notFound);
        assert.deepEqual(ofOutsider, notFound);
        assert.deepEqual(yield* rolesIn(acme), {
          [ada]: "owner",
          [grace]: "owner",
          [alan]: "member",
        });
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect(
  "a handover to a member, by an admin, of the account's first workspace, or of a workspace the account is not in is refused, and moves no role",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const alan = yield* openGithubAccount("Alan Turing");
        const mallory = yield* openGithubAccount("Mallory");

        const acme = yield* openTeam(plugin.api, ada, [
          { userId: grace, role: "admin" },
          { userId: alan, role: "member" },
        ]);

        const first = Option.getOrThrow(yield* ensurePersonalWorkspace(ada, plugin.seams));
        yield* Effect.promise(() =>
          plugin.api.addMember({ body: { userId: grace, organizationId: first, role: "admin" } }),
        );

        const toMember = yield* transferring(plugin, ada, acme, alan);
        const byAdmin = yield* transferring(plugin, grace, acme, alan);
        const ofFirst = yield* transferring(plugin, ada, first, grace);
        const byOutsider = yield* transferring(plugin, mallory, acme, grace);

        const notPermitted = refusedAs(
          HOSTED_HTTP_STATUS.FORBIDDEN,
          HOSTED_API_ERROR.NOT_PERMITTED,
        );

        assert.deepEqual(toMember, notPermitted);
        assert.deepEqual(byAdmin, notPermitted);
        assert.deepEqual(ofFirst, notPermitted);
        assert.deepEqual(
          byOutsider,
          refusedAs(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(yield* rolesIn(acme), {
          [ada]: "owner",
          [grace]: "admin",
          [alan]: "member",
        });
        assert.deepEqual(yield* rolesIn(first), { [ada]: "owner", [grace]: "admin" });
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect(
  "the owner removes an admin, an admin cannot remove another admin, and nobody removes themselves",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const alan = yield* openGithubAccount("Alan Turing");
        const linus = yield* openGithubAccount("Linus Torvalds");

        const acme = yield* openTeam(plugin.api, ada, [
          { userId: grace, role: "admin" },
          { userId: alan, role: "admin" },
          { userId: linus, role: "admin" },
        ]);

        const adminOfAdmin = yield* removing(plugin, grace, acme, alan);
        const adminOfSelf = yield* removing(plugin, grace, acme, grace);
        const ownerOfSelf = yield* removing(plugin, ada, acme, ada);
        const ownerOfAdmin = rolesAnswered(yield* removing(plugin, ada, acme, linus));

        const notPermitted = refusedAs(
          HOSTED_HTTP_STATUS.FORBIDDEN,
          HOSTED_API_ERROR.NOT_PERMITTED,
        );

        assert.deepEqual(adminOfAdmin, notPermitted);
        assert.deepEqual(adminOfSelf, notPermitted);
        assert.deepEqual(ownerOfSelf, notPermitted);
        assert.deepEqual(ownerOfAdmin, { [ada]: "owner", [grace]: "admin", [alan]: "admin" });
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect(
  "an owner and an admin rename the workspace, its ends trimmed and its slug left as it was, and a member is refused",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const alan = yield* openGithubAccount("Alan Turing");

        const acme = yield* openTeam(plugin.api, ada, [
          { userId: grace, role: "admin" },
          { userId: alan, role: "member" },
        ]);

        const slug = `acme-${ada}`;

        const byOwner = readAs(
          yield* renaming(plugin, ada, acme, "  Acme Labs "),
          workspaceAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        ).workspace;

        const byAdmin = readAs(
          yield* renaming(plugin, grace, acme, "Acme Research"),
          workspaceAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        ).workspace;

        const byMember = yield* renaming(plugin, alan, acme, "Alan's");

        assert.deepEqual(
          { name: byOwner.name, slug: byOwner.slug, role: byOwner.role },
          { name: "Acme Labs", slug, role: WORKSPACE_ROLE.OWNER },
        );
        assert.deepEqual(
          { name: byAdmin.name, slug: byAdmin.slug, role: byAdmin.role },
          { name: "Acme Research", slug, role: WORKSPACE_ROLE.ADMIN },
        );
        assert.deepEqual(
          byMember,
          refusedAs(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.deepEqual(yield* organizationOf(acme), { name: "Acme Research", slug });
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect(
  "an owner or admin turns a workspace experiment on or off for every member, naming who did, a retired experiment's stored choice is not served, and a member, an outsider, or an account's own experiment is refused",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const alan = yield* openGithubAccount("Alan Turing");
        const mallory = yield* openGithubAccount("Mallory");

        const acme = yield* openTeam(plugin.api, ada, [
          { userId: grace, role: "admin" },
          { userId: alan, role: "member" },
        ]);

        yield* Database.use((db) =>
          db.insert(workspaceExperiment).values({
            organizationId: acme,
            experiment: RETIRED_WORKSPACE_EXPERIMENT.REPLY_BUTTONS,
            on: true,
            changedBy: ada,
            changedAt: new Date(0),
          }),
        );

        const byOwner = yield* settingExperiment(
          plugin,
          ada,
          acme,
          EXPERIMENT.QUIET_TASK_NUDGES,
          false,
        );

        const byAdmin = readAs(
          yield* settingExperiment(plugin, grace, acme, EXPERIMENT.QUIET_TASK_NUDGES, true),
          workspaceAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        ).workspace;

        const byMember = yield* settingExperiment(
          plugin,
          alan,
          acme,
          EXPERIMENT.QUIET_TASK_NUDGES,
          false,
        );

        const byOutsider = yield* settingExperiment(
          plugin,
          mallory,
          acme,
          EXPERIMENT.QUIET_TASK_NUDGES,
          false,
        );

        const accountsOwn = yield* settingExperiment(
          plugin,
          ada,
          acme,
          EXPERIMENT.INBOX_VIEWS,
          true,
        );

        const alansListed = yield* workspacesOf(plugin.seams, NO_GITHUB_TO_READ, alan);

        assert.equal(byOwner.status, HOSTED_HTTP_STATUS.OK);

        const chosen = (listed: Workspace | undefined) =>
          (listed?.experiments ?? []).map(({ experiment, on, changedBy }) => ({
            experiment,
            on,
            changedBy: changedBy?.name,
          }));

        const expected = [
          { experiment: "custom-mcp-servers", on: true, changedBy: undefined },
          { experiment: "gemini", on: true, changedBy: undefined },
          {
            experiment: "harness-switch",
            on: true,
            changedBy: undefined,
          },
          { experiment: EXPERIMENT.QUIET_TASK_NUDGES, on: true, changedBy: "Grace Hopper" },
        ];

        assert.deepEqual(chosen(byAdmin), expected);
        assert.deepEqual(chosen(alansListed.find((each) => each.id === acme)), expected);
        assert.deepEqual(
          byMember,
          refusedAs(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.deepEqual(
          byOutsider,
          refusedAs(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          accountsOwn,
          refusedAs(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect(
  "the owner changes the slug, a link under the old one still names the workspace to its members alone, and an admin or a member is refused",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const alan = yield* openGithubAccount("Alan Turing");
        const mallory = yield* openGithubAccount("Mallory");

        const acme = yield* openTeam(plugin.api, ada, [
          { userId: grace, role: "admin" },
          { userId: alan, role: "member" },
        ]);

        yield* openTeam(plugin.api, grace, []);
        const before = `acme-${ada}`;

        const byOwner = readAs(
          yield* settingSlug(plugin, ada, acme, "acme-labs"),
          workspaceAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        ).workspace;

        const byAdmin = yield* settingSlug(plugin, grace, acme, "grace-labs");
        const byMember = yield* settingSlug(plugin, alan, acme, "alan-labs");
        const byOutsider = yield* settingSlug(plugin, mallory, acme, "mallory-labs");

        assert.deepEqual(
          { slug: byOwner.slug, formerSlugs: byOwner.formerSlugs },
          { slug: "acme-labs", formerSlugs: [before] },
        );

        const notPermitted = refusedAs(
          HOSTED_HTTP_STATUS.FORBIDDEN,
          HOSTED_API_ERROR.NOT_PERMITTED,
        );

        assert.deepEqual(byAdmin, notPermitted);
        assert.deepEqual(byMember, notPermitted);
        assert.deepEqual(
          byOutsider,
          refusedAs(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(yield* organizationOf(acme), { name: "Acme", slug: "acme-labs" });
        const gracesListed = yield* workspacesOf(plugin.seams, NO_GITHUB_TO_READ, grace);
        assert.equal(workspaceOfSlug(gracesListed, before.toUpperCase())?.id, acme);
        assert.equal(workspaceOfSlug(gracesListed, "acme-labs")?.id, acme);
        const mallorysListed = yield* workspacesOf(plugin.seams, NO_GITHUB_TO_READ, mallory);
        assert.equal(workspaceOfSlug(mallorysListed, before), undefined);

        const back = readAs(
          yield* settingSlug(plugin, ada, acme, before),
          workspaceAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        ).workspace;

        assert.deepEqual(
          { slug: back.slug, formerSlugs: back.formerSlugs },
          { slug: before, formerSlugs: ["acme-labs"] },
        );
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect(
  "an owner and an admin set the workspace's photo, which the list then versions and the photo's path serves, null removes it, and a member is refused",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const alan = yield* openGithubAccount("Alan Turing");

        const acme = yield* openTeam(plugin.api, ada, [
          { userId: grace, role: "admin" },
          { userId: alan, role: "member" },
        ]);

        const png = "iVBORw0KGgo=";
        const webp = "UklGRgAAAABXRUJQ";

        const listed = (userId: string) =>
          Effect.map(
            workspacesOf(plugin.seams, NO_GITHUB_TO_READ, userId),
            (workspaces) => workspaces.find((each) => each.id === acme)?.photoVersion,
          );

        const byOwner = readAs(
          yield* settingPhoto(plugin, ada, acme, `data:image/png;base64,${png}`),
          workspaceAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        ).workspace;

        const ownerVersion = yield* listed(alan);
        const ownerPhoto = yield* readPhoto(plugin.seams, alan, acme);

        const byAdmin = readAs(
          yield* settingPhoto(plugin, grace, acme, `data:image/webp;base64,${webp}`),
          workspaceAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        ).workspace;

        const adminPhoto = yield* readPhoto(plugin.seams, alan, acme);
        const byMember = yield* settingPhoto(plugin, alan, acme, null);
        const keptThroughMember = yield* logoOf(acme);

        const removed = readAs(
          yield* settingPhoto(plugin, grace, acme, null),
          workspaceAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        ).workspace;

        assert.ok(byOwner.photoVersion !== undefined, "the owner's photo is versioned");
        assert.equal(ownerVersion, byOwner.photoVersion);
        assert.deepEqual(
          {
            status: ownerPhoto.status,
            contentType: ownerPhoto.contentType,
            base64: ownerPhoto.base64,
          },
          { status: HOSTED_HTTP_STATUS.OK, contentType: "image/png", base64: png },
        );
        assert.ok(byAdmin.photoVersion !== undefined, "the admin's photo is versioned");
        assert.notEqual(byAdmin.photoVersion, byOwner.photoVersion);
        assert.deepEqual(
          {
            status: adminPhoto.status,
            contentType: adminPhoto.contentType,
            base64: adminPhoto.base64,
          },
          { status: HOSTED_HTTP_STATUS.OK, contentType: "image/webp", base64: webp },
        );
        assert.deepEqual(
          byMember,
          refusedAs(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.equal(keptThroughMember, `data:image/webp;base64,${webp}`);
        assert.equal(removed.photoVersion, undefined);
        assert.equal(yield* listed(alan), undefined);
        assert.equal(
          (yield* readPhoto(plugin.seams, alan, acme)).status,
          HOSTED_HTTP_STATUS.NOT_FOUND,
        );
        assert.equal(yield* logoOf(acme), null);
      }).pipe(Effect.provide(plugin.database));
    }),
);

const liveInvitationsOf = (readerId: string, workspaceId: string, now: number) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;

    const statement = Option.getOrThrow(
      workspaceInvitationsRead.statements({ userId: readerId, workspaceId }),
    ).invitations;

    const rows = yield* Effect.all({
      invitations: sql.unsafe(statement.sql, [...statement.params]),
    });

    return pendingInvitationsOf(
      orderedLiveParts(
        WORKSPACE_INVITATIONS_READ,
        yield* Schema.decodeUnknownEffect(WORKSPACE_INVITATIONS_READ.rows)(rows),
      ),
      ORIGIN,
      now,
    );
  });

it.effect(
  "the live statement delivers the pending invitations the held read lists, the expired left out by the desktop's clock, to an owner and an admin, and none to a member or an outsider",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const sam = yield* openGithubAccount("Sam Member");
        const outsider = yield* openGithubAccount("Olive Outsider");

        const acme = yield* openTeam(plugin.api, ada, [
          { userId: grace, role: "admin" },
          { userId: sam, role: "member" },
        ]);

        const madeFor = (email: string, role = "member") =>
          Effect.map(
            inviting(plugin, ada, acme, email, role),
            (made) =>
              readAs(made, workspaceInvitationAnswerSchema, HOSTED_HTTP_STATUS.CREATED).invitation,
          );

        yield* madeFor("alan@example.com");
        yield* madeFor("bea@example.com", "admin");
        const canceled = yield* madeFor("carl@example.com");
        const expired = yield* madeFor("dora@example.com");
        yield* postedAs(plugin, ada, HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS_CANCEL, {
          workspaceId: acme,
          invitationId: canceled.id,
        });
        const now = yield* Clock.currentTimeMillis;
        yield* Database.use((db) =>
          db
            .update(invitation)
            .set({ expiresAt: new Date(now) })
            .where(eq(invitation.id, expired.id)),
        );

        const held = readAs(
          yield* readUnderToken(plugin, ada, invitationsAt(acme)),
          workspaceInvitationsAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        ).invitations;

        assert.deepEqual(held.map((one) => one.email).toSorted(), [
          "alan@example.com",
          "bea@example.com",
        ]);

        for (const reader of [ada, grace]) {
          assert.deepEqual(yield* liveInvitationsOf(reader, acme, now), held);
        }

        assert.deepEqual(yield* liveInvitationsOf(sam, acme, now), []);
        assert.deepEqual(yield* liveInvitationsOf(outsider, acme, now), []);
      }).pipe(Effect.provide(plugin.database));
    }),
);

const offerAt = (id: string) =>
  `${HOSTED_SERVICE_PATH.WORKSPACES_INVITATION_OFFER}?${new URLSearchParams({ id })}`;

const verified = (userId: string) =>
  Effect.gen(function* () {
    yield* Database.use((db) =>
      db.update(user).set({ emailVerified: true }).where(eq(user.id, userId)),
    );

    return `${userId}@app.test`;
  });

it.effect(
  "the accept page's read says an invitation canceled or expired is spent, one for another address or an unverified one is refused, and asks for a session",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const alan = yield* openGithubAccount("Alan Turing");
        const alanAddress = yield* verified(alan);
        const kim = yield* openGithubAccount("Kim Lee");
        yield* verified(kim);
        const una = yield* openGithubAccount("Una Verified");
        const acme = yield* openTeam(plugin.api, ada, []);

        const invited = (email: string) =>
          Effect.map(
            inviting(plugin, ada, acme, email),
            (answer) =>
              readAs(answer, workspaceInvitationAnswerSchema, HOSTED_HTTP_STATUS.CREATED)
                .invitation,
          );

        const canceled = yield* invited("someone@example.com");
        yield* postedAs(plugin, ada, HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS_CANCEL, {
          workspaceId: acme,
          invitationId: canceled.id,
        });
        const forAlan = yield* invited(alanAddress);
        const forUna = yield* invited(`${una}@app.test`);

        const spentWhenCanceled = yield* readInSession(plugin, alan, offerAt(canceled.id));
        const otherAddress = yield* readInSession(plugin, kim, offerAt(forAlan.id));
        const unverifiedAddress = yield* readInSession(plugin, una, offerAt(forUna.id));

        const noSession = yield* send(
          plugin.seams,
          NO_GITHUB_TO_READ,
          bearerRequest(offerAt(forAlan.id), undefined),
          plugin,
        );

        yield* TestClock.setTime(Date.parse(forAlan.expiresAt) + 1);
        const spentWhenExpired = yield* readInSession(plugin, alan, offerAt(forAlan.id));

        assert.deepEqual(spentWhenCanceled.body, { refused: "spent" });
        assert.deepEqual(otherAddress.body, { refused: "not-recipient" });
        assert.deepEqual(unverifiedAddress.body, { refused: "unverified" });
        assert.equal(noSession.status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
        assert.deepEqual(spentWhenExpired.body, { refused: "spent" });

        const offerRefusals = (userId: string) =>
          countedProperties(userId, SERVER_EVENT.WORKSPACE_INVITE_REFUSE);

        assert.deepEqual(
          [offerRefusals(alan), offerRefusals(kim), offerRefusals(una)],
          [
            [{ refusal: "spent" }, { refusal: "spent" }],
            [{ refusal: "not-recipient" }],
            [{ refusal: "unverified" }],
          ],
        );

        for (const refusal of ["spent", "not-recipient", "unverified"]) {
          assert.ok(
            LOGGED.some((line) =>
              line.startsWith(JSON.stringify(["an invitation offer was refused", { refusal }])),
            ),
          );
        }

        for (const kept of [alanAddress, `${una}@app.test`, forAlan.id, forUna.id, canceled.id]) {
          assert.ok(LOGGED.every((line) => !line.includes(kept)));
        }
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect("an admin's invitation as an admin is refused, and the owner invites as an admin", () =>
  Effect.gen(function* () {
    const plugin = yield* openWorkspacePlugin;
    yield* Effect.gen(function* () {
      const ada = yield* openGithubAccount("Ada Lovelace");
      const grace = yield* openGithubAccount("Grace Hopper");
      const acme = yield* openTeam(plugin.api, ada, [{ userId: grace, role: "admin" }]);

      const byAdmin = yield* inviting(plugin, grace, acme, "alan@example.com", "admin");

      const byOwner = readAs(
        yield* inviting(plugin, ada, acme, "alan@example.com", "admin"),
        workspaceInvitationAnswerSchema,
        HOSTED_HTTP_STATUS.CREATED,
      ).invitation;

      assert.deepEqual(
        byAdmin,
        refusedAs(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
      );
      assert.deepEqual(
        { email: byOwner.email, role: byOwner.role },
        {
          email: "alan@example.com",
          role: "admin",
        },
      );
    }).pipe(Effect.provide(plugin.database));
  }),
);

it.effect(
  "a member neither invites nor reads invitations, and another workspace's invitation is not canceled",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const acme = yield* openTeam(plugin.api, ada, [{ userId: grace, role: "member" }]);
        const other = yield* openTeam(plugin.api, grace, []);

        const elsewhere = readAs(
          yield* inviting(plugin, grace, other, "someone@example.com"),
          workspaceInvitationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
        ).invitation;

        const answers = [
          yield* inviting(plugin, grace, acme, "alan@example.com"),
          yield* readUnderToken(plugin, grace, invitationsAt(acme)),
        ];

        const crossed = yield* postedAs(
          plugin,
          ada,
          HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS_CANCEL,
          { workspaceId: acme, invitationId: elsewhere.id },
        );

        const notPermitted = refusedAs(
          HOSTED_HTTP_STATUS.FORBIDDEN,
          HOSTED_API_ERROR.NOT_PERMITTED,
        );

        assert.deepEqual(answers, [notPermitted, notPermitted]);
        assert.deepEqual(
          crossed,
          refusedAs(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect(
  "an invitation stored with no role reads as a member's in both lists and in its offer",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const alan = yield* openGithubAccount("Alan Turing");
        const acme = yield* openTeam(plugin.api, ada, []);

        const made = readAs(
          yield* inviting(plugin, ada, acme, yield* verified(alan), "admin"),
          workspaceInvitationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
        ).invitation;

        yield* Database.use((db) =>
          db.update(invitation).set({ role: null }).where(eq(invitation.id, made.id)),
        );

        const listed = readAs(
          yield* readUnderToken(plugin, ada, invitationsAt(acme)),
          workspaceInvitationsAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        ).invitations;

        const offered = readAs(
          yield* readInSession(plugin, alan, offerAt(made.id)),
          invitationOfferAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        );

        expect(listed.map(({ id, role }) => ({ id, role }))).toEqual([
          { id: made.id, role: "member" },
        ]);
        expect(yield* liveInvitationsOf(ada, acme, yield* Clock.currentTimeMillis)).toEqual(listed);
        expect("offer" in offered ? offered.offer.role : undefined).toBe("member");
      }).pipe(Effect.provide(plugin.database));
    }),
);

const offeredPicture = (plugin: WorkspacePlugin, userId: string, invitationId: string) =>
  Effect.map(readInSession(plugin, userId, offerAt(invitationId)), (answer) => {
    const read = readAs(answer, invitationOfferAnswerSchema, HOSTED_HTTP_STATUS.OK);
    const picture = "offer" in read ? read.offer.pictureUrl : undefined;

    return picture ?? assert.fail(`the offer carries no picture: ${JSON.stringify(read)}`);
  });

const readLogo = (seams: WorkspaceSeams, address: string) =>
  answered(seams, NO_GITHUB_TO_READ, new Request(address), NO_SESSION, async (response) => ({
    status: response.status,
    contentType: response.headers.get("content-type"),
    base64: Buffer.from(await response.arrayBuffer()).toString("base64"),
  }));

const offerOfLogo = (plugin: WorkspacePlugin, logo: string) =>
  Effect.gen(function* () {
    const ada = yield* openGithubAccount("Ada Lovelace");
    const alan = yield* openGithubAccount("Alan Turing");
    const acme = yield* openTeam(plugin.api, ada, []);
    yield* Database.use((db) =>
      db.update(organization).set({ logo }).where(eq(organization.id, acme)),
    );

    const made = readAs(
      yield* inviting(plugin, ada, acme, yield* verified(alan)),
      workspaceInvitationAnswerSchema,
      HOSTED_HTTP_STATUS.CREATED,
    ).invitation;

    return { acme, address: yield* offeredPicture(plugin, alan, made.id) };
  });

it.effect(
  "the invitation's offer and its email carry the workspace's photo at an address anyone may load",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const png = "iVBORw0KGgo=";
        const mailed = RESEND.requests.length;
        const { address } = yield* offerOfLogo(plugin, `data:image/png;base64,${png}`);
        const email = String(JSON.parse(String(RESEND.requests[mailed]?.body)).html);

        assert.equal(new URL(address).pathname, WORKSPACE_LOGO_ROUTE.PATH);
        assert.ok(email.includes(`src="${address.replaceAll("&", "&amp;")}"`), email);
        assert.deepEqual(yield* readLogo(plugin.seams, address), {
          status: HOSTED_HTTP_STATUS.OK,
          contentType: "image/png",
          base64: png,
        });
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect("the photo's address is not found once the photo it names is replaced or removed", () =>
  Effect.gen(function* () {
    const plugin = yield* openWorkspacePlugin;
    yield* Effect.gen(function* () {
      const { acme, address } = yield* offerOfLogo(plugin, "data:image/png;base64,iVBORw0KGgo=");

      const keepLogo = (logo: string | null) =>
        Database.use((db) =>
          db.update(organization).set({ logo }).where(eq(organization.id, acme)),
        );

      yield* keepLogo("data:image/webp;base64,UklGRgAAAABXRUJQ");
      const stale = yield* readLogo(plugin.seams, address);
      yield* keepLogo(null);
      const removed = yield* readLogo(plugin.seams, address);

      assert.equal(stale.status, HOSTED_HTTP_STATUS.NOT_FOUND);
      assert.equal(removed.status, HOSTED_HTTP_STATUS.NOT_FOUND);
    }).pipe(Effect.provide(plugin.database));
  }),
);

const invitingBatch = (
  plugin: WorkspacePlugin,
  userId: string,
  workspaceId: string,
  emails: readonly string[],
  role = "member",
) =>
  postedAs(plugin, userId, HOSTED_SERVICE_PATH.WORKSPACES_INVITATIONS_BATCH, {
    workspaceId,
    emails,
    role,
  });

it.effect(
  "batch invitations accept valid addresses, report per-email refusals, enforce isolation and roles, and keep single-email invitations working",
  () =>
    Effect.gen(function* () {
      const plugin = yield* openWorkspacePlugin;
      yield* Effect.gen(function* () {
        const ada = yield* openGithubAccount("Ada Lovelace");
        const grace = yield* openGithubAccount("Grace Hopper");
        const sam = yield* openGithubAccount("Sam Member");
        const outsider = yield* openGithubAccount("Olive Outsider");

        const acme = yield* openTeam(plugin.api, ada, [
          { userId: grace, role: "admin" },
          { userId: sam, role: "member" },
        ]);

        const single = readAs(
          yield* inviting(plugin, ada, acme, "existing@example.com"),
          workspaceInvitationAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
        );

        expect(single.invitation.email).toBe("existing@example.com");

        const mailedBefore = RESEND.requests.length;

        const allOk = readAs(
          yield* invitingBatch(plugin, ada, acme, ["first@example.com", "second@example.com"]),
          workspaceInviteBatchAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
        );

        expect(allOk.invitations.map((one) => one.email)).toEqual([
          "first@example.com",
          "second@example.com",
        ]);
        expect(allOk.refused).toEqual([]);
        expect(RESEND.requests.length - mailedBefore).toBe(2);

        const partial = readAs(
          yield* invitingBatch(plugin, grace, acme, [
            "fresh@example.com",
            "existing@example.com",
            `${sam}@app.test`,
            "FRESH@example.com",
            "not-an-email",
          ]),
          workspaceInviteBatchAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
        );

        expect(partial.invitations.map((one) => one.email)).toEqual(["fresh@example.com"]);
        expect(partial.refused).toEqual([
          { email: "existing@example.com", reason: WORKSPACE_INVITE_REFUSAL.ALREADY_INVITED },
          { email: `${sam}@app.test`, reason: WORKSPACE_INVITE_REFUSAL.ALREADY_INVITED },
          { email: "fresh@example.com", reason: WORKSPACE_INVITE_REFUSAL.ALREADY_INVITED },
          { email: "not-an-email", reason: WORKSPACE_INVITE_REFUSAL.INVALID_EMAIL },
        ]);

        const adminAskingAdmin = yield* invitingBatch(
          plugin,
          grace,
          acme,
          ["lead@example.com"],
          "admin",
        );

        expect(adminAskingAdmin.status).toBe(HOSTED_HTTP_STATUS.FORBIDDEN);

        const ownerAskingAdmin = readAs(
          yield* invitingBatch(plugin, ada, acme, ["lead@example.com"], "admin"),
          workspaceInviteBatchAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
        );

        expect(
          ownerAskingAdmin.invitations.map((one) => ({ email: one.email, role: one.role })),
        ).toEqual([{ email: "lead@example.com", role: "admin" }]);

        const memberAsking = yield* invitingBatch(plugin, sam, acme, ["nope@example.com"]);
        expect(memberAsking.status).toBe(HOSTED_HTTP_STATUS.FORBIDDEN);

        const outsiderAsking = yield* invitingBatch(plugin, outsider, acme, ["nope@example.com"]);
        expect(outsiderAsking.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);

        const listed = readAs(
          yield* readUnderToken(plugin, ada, invitationsAt(acme)),
          workspaceInvitationsAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
        );

        expect(listed.invitations.map((one) => one.email).toSorted()).toEqual([
          "existing@example.com",
          "first@example.com",
          "fresh@example.com",
          "lead@example.com",
          "second@example.com",
        ]);
      }).pipe(Effect.provide(plugin.database));
    }),
);

it.effect("an address whose invitation expired is invited again, alone or in a batch", () =>
  Effect.gen(function* () {
    const plugin = yield* openWorkspacePlugin;
    yield* Effect.gen(function* () {
      const ada = yield* openGithubAccount("Ada Lovelace");
      const acme = yield* openTeam(plugin.api, ada, []);
      const alan = "alan@example.com";
      const bea = "bea@example.com";
      yield* invitingBatch(plugin, ada, acme, [alan, bea]);
      const now = yield* Clock.currentTimeMillis;
      yield* Database.use((db) =>
        db
          .update(invitation)
          .set({ expiresAt: new Date(now) })
          .where(eq(invitation.organizationId, acme)),
      );

      const alone = yield* inviting(plugin, ada, acme, alan);
      expect(alone.status).toBe(HOSTED_HTTP_STATUS.CREATED);

      const batch = readAs(
        yield* invitingBatch(plugin, ada, acme, [bea]),
        workspaceInviteBatchAnswerSchema,
        HOSTED_HTTP_STATUS.CREATED,
      );

      expect(batch.invitations.map((one) => one.email)).toEqual([bea]);
      expect(batch.refused).toEqual([]);

      const rows = yield* Database.use((db) =>
        db
          .select({ email: invitation.email, status: invitation.status })
          .from(invitation)
          .orderBy(invitation.email, invitation.status),
      );

      expect(rows).toEqual([
        { email: alan, status: "canceled" },
        { email: alan, status: "pending" },
        { email: bea, status: "canceled" },
        { email: bea, status: "pending" },
      ]);
    }).pipe(Effect.provide(plugin.database));
  }),
);
