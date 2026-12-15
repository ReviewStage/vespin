import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, joinWorkspace, openWorkspace, WORKSPACE_ROLE } from "@repo/database/testing";
import { HOSTED_API_ERROR, HOSTED_SERVICE_PATH } from "@repo/features";
import {
  INTEGRATION_LANDING_STATUS,
  INTEGRATION_PROVIDER,
  type IntegrationLandingStatus,
  integrationLandingPath,
} from "@repo/features/integration-wire";
import { workspaceLinearAnswerSchema } from "@repo/features/linear-install-wire";
import type { WireBoundaryInput } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Clock, type Context, Effect, Fiber, Layer, Option, Redacted, Schema } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import type { WebServices } from "../../runtime.js";
import { sessionOfBearer, signedInHeaders } from "../../testing/bearer-session.js";
import { hostedFetchAsClient } from "../../testing/hosted-client.js";
import { LinearApp, type LinearAppSettings, linearAppService } from "./linear-app-config.js";
import { linearInstallApp } from "./linear-install-app.js";
import { linearInstallProcedures } from "./linear-install-procedures.js";

const ORIGIN = "https://app.test";

const CALLBACK = `${ORIGIN}${HOSTED_SERVICE_PATH.LINEAR_INSTALLED}`;

const SETTINGS: LinearAppSettings = {
  clientId: "client-id",
  clientSecret: Redacted.make("client-secret"),
  webhookSecret: Redacted.make("webhook-secret"),
};

const GRANTED_CODE = "granted-code";

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

function linearApi(organization: LinearOrganization) {
  const heard: string[] = [];
  const stalled = { now: false };

  const layer = fakeHttpClientLayer(async (url, init) => {
    const { pathname } = new URL(url);
    heard.push(pathname);

    if (stalled.now) return new Promise<Response>(() => undefined);

    if (pathname === "/oauth/token") {
      const form = new URLSearchParams(await new Response(init.body).text());

      const granted =
        form.get("grant_type") === "authorization_code" &&
        form.get("code") === GRANTED_CODE &&
        form.get("redirect_uri") === CALLBACK &&
        form.get("client_id") === SETTINGS.clientId &&
        form.get("client_secret") === Redacted.value(SETTINGS.clientSecret);

      return granted
        ? Response.json({ access_token: "linear-token", token_type: "Bearer" })
        : Response.json({ error: "invalid_grant" }, { status: 400 });
    }

    if (pathname === "/graphql") {
      return new Headers(init.headers).get("authorization") === "Bearer linear-token"
        ? Response.json({ data: { organization } })
        : Response.json({ errors: [{ message: "unauthorized" }] }, { status: 401 });
    }

    return Response.json({}, { status: 404 });
  });

  return { layer, heard, stalled };
}

interface LinearOrganization {
  readonly id: string;
  readonly name: string;
}

const standing = (allowedWorkspaces?: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const organization = { id: `linear-org-${randomUUID()}`, name: "Acme" };
    const linear = linearApi(organization);

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(LinearApp, linearAppService(SETTINGS, [], allowedWorkspaces)),
      linear.layer,
    );

    const app = HttpRouter.toWebHandler(
      linearInstallApp({ resolveSessionUserId: sessionOfBearer }).pipe(
        HttpRouter.provideRequest(services),
      ),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => app.dispose()));
    const context = yield* Effect.context<never>().pipe(Effect.provide(services));

    const procedures = hostedFetchAsClient({
      workspaceLinear: linearInstallProcedures({
        resolveUserId: (incoming) =>
          Effect.succeed(
            Option.fromNullishOr(incoming.headers.get("authorization")?.replace("Bearer ", "")),
          ),
      }),
    });

    // SAFETY: the procedures yield the database, the Linear app and the HTTP client alone, which is all a test provides of the web runtime's services.
    const webServices = context as Context.Context<WebServices>;

    const send = (path: string, userId: string, body?: WireBoundaryInput) =>
      Effect.gen(function* () {
        const response = yield* Effect.promise(() =>
          procedures(
            new Request(new URL(path, ORIGIN), {
              method: body === undefined ? "GET" : "POST",
              headers: {
                authorization: `Bearer ${userId}`,
                ...(body === undefined ? undefined : { "content-type": "application/json" }),
              },
              ...(body === undefined ? undefined : { body: JSON.stringify(body) }),
            }),
            webServices,
          ),
        );

        // SAFETY: the router answers JSON; the test compares it as the wire value it is.
        const answer = (yield* Effect.promise(() => response.json())) as WireBoundaryInput;

        return { status: response.status, body: answer };
      });

    const install = (userId: string, workspaceId: string) =>
      Effect.map(
        send(HOSTED_SERVICE_PATH.WORKSPACE_LINEAR_INSTALL, userId, { workspaceId }),
        (answer) => {
          // SAFETY: an install answers `{ url }`, or a refusal that carries none.
          const { url } = answer.body as { url?: string };

          return { ...answer, authorize: url === undefined ? undefined : new URL(url) };
        },
      );

    const returned = (query: Readonly<Record<string, string>>, signedIn?: string) =>
      Effect.gen(function* () {
        const response = yield* Effect.promise(() =>
          app.handler(
            new Request(`${CALLBACK}?${new URLSearchParams(query)}`, {
              headers: signedInHeaders(signedIn),
            }),
          ),
        );

        return response.headers.get("location");
      });

    return {
      organization,
      linear,
      install,
      returned,
      read: (userId: string, workspaceId: string) =>
        send(
          `${HOSTED_SERVICE_PATH.WORKSPACE_LINEAR_INSTALLATIONS}?workspaceId=${workspaceId}`,
          userId,
        ),
      disconnect: (userId: string, workspaceId: string, organizationId: string) =>
        send(HOSTED_SERVICE_PATH.WORKSPACE_LINEAR_DISCONNECT, userId, {
          workspaceId,
          organizationId,
        }),
    };
  });

const team = Effect.gen(function* () {
  const owner = yield* openAccount;
  const admin = yield* openAccount;
  const member = yield* openAccount;
  const stranger = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  yield* joinWorkspace(workspaceId, admin, WORKSPACE_ROLE.ADMIN);
  yield* joinWorkspace(workspaceId, member, WORKSPACE_ROLE.MEMBER);

  return { owner, admin, member, stranger, workspaceId };
});

const landed = (status: IntegrationLandingStatus) =>
  integrationLandingPath(INTEGRATION_PROVIDER.LINEAR, status);

it.layer(getTestDB())("a workspace's Linear app", (it) => {
  it.effect(
    "an admin installs the app as an app actor, and the workspace reads the Linear organization it landed in",
    () =>
      Effect.gen(function* () {
        const group = yield* standing();
        const { admin, member, workspaceId } = yield* team;

        const begun = yield* group.install(admin, workspaceId);
        const authorize = begun.authorize;

        expect(authorize?.origin).toBe("https://linear.app");
        expect(authorize?.searchParams.get("actor")).toBe("app");
        expect(authorize?.searchParams.get("client_id")).toBe(SETTINGS.clientId);
        expect(authorize?.searchParams.get("redirect_uri")).toBe(CALLBACK);

        const landing = yield* group.returned(
          { code: GRANTED_CODE, state: authorize?.searchParams.get("state") ?? "" },
          admin,
        );

        const read = yield* group.read(member, workspaceId);

        expect(landing).toBe(landed(INTEGRATION_LANDING_STATUS.CONNECTED));
        expect(read.body).toEqual({
          configured: true,
          organizations: [{ organizationId: group.organization.id, name: "Acme" }],
        });
      }),
  );

  it.effect(
    "a member may not install, a stranger finds no workspace, and a workspace off the allowed list reads as not configured",
    () =>
      Effect.gen(function* () {
        const { member, stranger, workspaceId } = yield* team;
        const other = yield* team;
        const group = yield* standing(new Set([workspaceId]));

        const refused = yield* group.install(member, workspaceId);
        const unknown = yield* group.install(stranger, workspaceId);
        const offList = yield* group.install(other.admin, other.workspaceId);
        const offListRead = yield* group.read(other.member, other.workspaceId);

        expect({ status: refused.status, body: refused.body }).toEqual({
          status: HOSTED_HTTP_STATUS.FORBIDDEN,
          body: { error: HOSTED_API_ERROR.NOT_PERMITTED },
        });
        expect(unknown.body).toEqual({ error: HOSTED_API_ERROR.NOT_FOUND });
        expect(offList.body).toEqual({ error: HOSTED_API_ERROR.UNAVAILABLE });
        expect(offListRead.body).toEqual({ configured: false, organizations: [] });
      }),
  );

  it.effect(
    "a declined, replayed, or other browser's return links nothing and never reaches Linear",
    () =>
      Effect.gen(function* () {
        const group = yield* standing();
        const { admin, member, workspaceId } = yield* team;

        const declined = yield* group.install(admin, workspaceId);
        const otherBrowser = yield* group.install(admin, workspaceId);
        const declinedState = declined.authorize?.searchParams.get("state") ?? "";

        const declinedLanding = yield* group.returned(
          { error: "access_denied", state: declinedState },
          admin,
        );

        const replayed = yield* group.returned({ code: GRANTED_CODE, state: declinedState }, admin);

        const strangerBrowser = yield* group.returned(
          { code: GRANTED_CODE, state: otherBrowser.authorize?.searchParams.get("state") ?? "" },
          member,
        );

        const read = yield* group.read(admin, workspaceId);

        expect([declinedLanding, replayed, strangerBrowser]).toEqual([
          landed(INTEGRATION_LANDING_STATUS.NOT_COMPLETED),
          landed(INTEGRATION_LANDING_STATUS.EXPIRED),
          landed(INTEGRATION_LANDING_STATUS.EXPIRED),
        ]);
        expect(read.body).toEqual({ configured: true, organizations: [] });
        expect(group.linear.heard).toEqual([]);
      }),
  );

  it.effect("an admin disconnects the organization, and a member may not", () =>
    Effect.gen(function* () {
      const group = yield* standing();
      const { admin, member, workspaceId } = yield* team;
      const begun = yield* group.install(admin, workspaceId);

      yield* group.returned(
        { code: GRANTED_CODE, state: begun.authorize?.searchParams.get("state") ?? "" },
        admin,
      );

      const refused = yield* group.disconnect(member, workspaceId, group.organization.id);
      const disconnected = yield* group.disconnect(admin, workspaceId, group.organization.id);

      const { txid, ...answered } = Schema.decodeUnknownSync(workspaceLinearAnswerSchema)(
        disconnected.body,
      );

      expect(refused.body).toEqual({ error: HOSTED_API_ERROR.NOT_PERMITTED });
      expect(answered).toEqual({ configured: true, organizations: [] });
      expect(txid).toBeDefined();
    }),
  );

  it.effect(
    "an install whose Linear calls never answer lands as unavailable and links nothing",
    () =>
      Effect.gen(function* () {
        const group = yield* standing();
        const { admin, workspaceId } = yield* team;
        const begun = yield* group.install(admin, workspaceId);
        group.linear.stalled.now = true;

        const landing = yield* Effect.forkChild(
          group.returned(
            { code: GRANTED_CODE, state: begun.authorize?.searchParams.get("state") ?? "" },
            admin,
          ),
        );

        yield* TestClock.adjust("11 seconds");
        const stalledLanding = yield* Fiber.join(landing);
        const read = yield* group.read(admin, workspaceId);

        expect(stalledLanding).toBe(landed(INTEGRATION_LANDING_STATUS.UNAVAILABLE));
        expect(read.body).toEqual({ configured: true, organizations: [] });
      }),
  );
});
