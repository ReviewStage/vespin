import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { archiveAgentCommitted } from "@repo/database/models/agent-store";
import { agentTable } from "@repo/database/schemas/agent";
import { organization, user } from "@repo/database/schemas/auth";
import { conversations } from "@repo/database/schemas/storage";
import { getTestDB, openTaskAgent, startTask } from "@repo/database/testing";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { memorySandbox } from "@repo/sandbox/testing";
import { eq } from "drizzle-orm";
import { Clock, Effect, Layer, Option, Redacted } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { vi } from "vitest";
import {
  AgentSandbox,
  type AgentSandboxService,
  PREVIEW_STANDING,
} from "../agents/terminal/agent-sandbox.js";
import { NOT_RUNNING_HEADER, RELAYED_HEADER } from "../agents/terminal/preview-relay.js";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { PageLinks, type PageSandbox } from "../pages/page-links.js";
import { noHostedEnvironment } from "../testing/hosted-environment.js";
import { previewProxyApp, previewSignInApp } from "./preview-app.js";
import {
  mintPreviewSession,
  PREVIEW_LINK,
  PREVIEW_NAME_KIND,
  type PreviewName,
  previewLabel,
  previewNameOf,
  previewOrigin,
} from "./preview-links.js";

const SANDBOX: PageSandbox = {
  origin: PAGE_SANDBOX_ORIGIN,
  key: Redacted.make("synthetic-page-link-key-for-tests-only-0000"),
  appOrigins: ["https://tryluke.dev"],
};

const openAccount = Effect.gen(function* () {
  const id = `user-${randomUUID()}`;
  yield* Database.use((db) =>
    db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` }),
  );

  return id;
});

// SAFETY: an archived agent is refused before its sandbox is asked anything, so no call of it is ever made.
const UNASKED_SANDBOX = Layer.succeed(AgentSandbox, {} as AgentSandboxService);

const previewRoute = (sandbox: Layer.Layer<AgentSandbox> = UNASKED_SANDBOX) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(PageLinks, { sandbox: SANDBOX }),
      Layer.succeed(HostedEnvironment, noHostedEnvironment),
      memorySandbox().layer,
    );

    const route = HttpRouter.toWebHandler(
      previewProxyApp({ sandbox }).pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => route.dispose()));

    return (request: Request) => Effect.promise(() => route.handler(request));
  });

const signInRoute = (userId: string) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Layer.succeed(PageLinks, { sandbox: SANDBOX }),
    );

    const route = HttpRouter.toWebHandler(
      previewSignInApp({ resolveUserId: () => Effect.succeed(Option.some(userId)) }).pipe(
        HttpRouter.provideRequest(services),
      ),
      { disableLogger: true },
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => route.dispose()));

    return (request: Request) => Effect.promise(() => route.handler(request));
  });

const standing = Effect.gen(function* () {
  const route = yield* previewRoute();

  return (
    userId: string,
    agentId: string,
    pageLoad = true,
    name: PreviewName = { kind: PREVIEW_NAME_KIND.AGENT, agentId },
  ) =>
    Effect.gen(function* () {
      const cookie = mintPreviewSession(
        SANDBOX,
        { userId, agentId },
        yield* Clock.currentTimeMillis,
      );

      const address = `${previewOrigin(SANDBOX, name)}${PREVIEW_LINK.PROXY_PATH}/app`;

      return yield* route(
        new Request(address, {
          headers: {
            cookie: `${PREVIEW_LINK.COOKIE}=${cookie}`,
            ...(pageLoad && { "sec-fetch-mode": "navigate" }),
          },
        }),
      );
    });
});

it.layer(getTestDB())("a shared port's preview host", (it) => {
  it.effect(
    "a host named by the agent's task reaches the agent its session admits, and sends a session for another agent to sign in",
    () =>
      Effect.gen(function* () {
        const visit = yield* standing;
        const member = yield* openAccount;
        const task = yield* startTask(member, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(member, task.workspaceId, task.id);
        const other = yield* openTaskAgent(member, task.workspaceId, task.id);
        yield* archiveAgentCommitted(yield* memberDb(member), agentId, true);

        const [workspace] = yield* (yield* Database)
          .select({ slug: organization.slug })
          .from(organization)
          .where(eq(organization.id, task.workspaceId));

        const name = previewNameOf(workspace?.slug ?? "", task.number ?? 0, agentId);
        assert.equal(name.kind, PREVIEW_NAME_KIND.TASK);

        const own = yield* visit(member, agentId, true, name);
        const another = yield* visit(member, other, true, name);

        assert.equal(own.status, HOSTED_HTTP_STATUS.CONFLICT);
        assert.equal(another.status, HOSTED_HTTP_STATUS.FOUND);
        const signIn = new URL(another.headers.get("location") ?? "");
        assert.equal(signIn.origin, "https://tryluke.dev");
        assert.equal(signIn.pathname, PREVIEW_LINK.SIGN_IN_PATH);
      }),
  );

  it.effect(
    "an unfurler's signed-out read of a preview link is answered the site's card, naming nothing of the task, with a link to sign in",
    () =>
      Effect.gen(function* () {
        const route = yield* previewRoute();

        const name: PreviewName = {
          kind: PREVIEW_NAME_KIND.TASK,
          slug: "acme",
          number: 42,
          agentHead: "abcdef",
        };

        const address = `${previewOrigin(SANDBOX, name)}${PREVIEW_LINK.PROXY_PATH}/`;

        const unfurled = yield* route(new Request(address));

        const fetched = yield* route(
          new Request(address, { headers: { "sec-fetch-mode": "cors" } }),
        );

        assert.equal(unfurled.status, HOSTED_HTTP_STATUS.OK);
        const html = yield* Effect.promise(() => unfurled.text());
        assert.ok(
          html.includes('<meta property="og:image" content="https://tryluke.dev/og-card.png">'),
        );
        assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image">'));
        assert.ok(!(html.match(/<meta[^>]*>/gu) ?? []).some((tag) => tag.includes("acme")));

        const signIn = new URL(
          /<a [^>]*href="([^"]*)"/u.exec(html)?.[1]?.replaceAll("&amp;", "&") ?? "",
        );

        assert.equal(
          `${signIn.origin}${signIn.pathname}`,
          `https://tryluke.dev${PREVIEW_LINK.SIGN_IN_PATH}`,
        );
        assert.equal(signIn.searchParams.get(PREVIEW_LINK.QUERY.PREVIEW), "acme-42-abcdef");
        assert.equal(fetched.status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
      }),
  );

  it.effect(
    "an account outside the preview's workspace that opens its sign-in step is shown a page to sign in with another account",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const outsider = yield* openAccount;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(owner, task.workspaceId, task.id);

        const [workspace] = yield* (yield* Database)
          .select({ slug: organization.slug })
          .from(organization)
          .where(eq(organization.id, task.workspaceId));

        const name = previewNameOf(workspace?.slug ?? "", task.number ?? 0, agentId);
        const step = `${PREVIEW_LINK.SIGN_IN_PATH}?${PREVIEW_LINK.QUERY.PREVIEW}=${previewLabel(name)}&${PREVIEW_LINK.QUERY.RETURN}=%2F`;
        const route = yield* signInRoute(outsider);

        const answer = yield* route(
          new Request(`https://tryluke.dev${step}`, { headers: { "sec-fetch-mode": "navigate" } }),
        );

        assert.equal(answer.status, HOSTED_HTTP_STATUS.NOT_FOUND);
        assert.equal(answer.headers.get("cache-control"), "private, no-store");
        const html = yield* Effect.promise(() => answer.text());
        const href = /<a [^>]*href="([^"]*)"/u.exec(html)?.[1]?.replaceAll("&amp;", "&") ?? "";
        const signIn = new URL(href, "https://tryluke.dev");

        assert.equal(signIn.pathname, "/sign-in");
        assert.equal(signIn.searchParams.get("return"), step);
      }),
  );

  it.effect(
    "a preview whose sandbox runs but whose dev server isn't answering keeps polling, rather than reporting ready into a page that never retries",
    () =>
      Effect.gen(function* () {
        const member = yield* openAccount;
        const task = yield* startTask(member, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(member, task.workspaceId, task.id);
        const db = yield* Database;

        const [agent] = yield* db
          .select({ conversationId: agentTable.conversationId })
          .from(agentTable)
          .where(eq(agentTable.id, agentId));

        yield* db
          .update(conversations)
          .set({ runtimeSessionId: "session-dev-server-down" })
          .where(eq(conversations.id, agent?.conversationId ?? ""));

        const preview: Pick<AgentSandboxService, "preview"> = {
          preview: () =>
            Effect.succeed({
              kind: PREVIEW_STANDING.READY,
              proxy: {
                url: "https://sb-dev-server-down.vercel.run",
                bearer: Redacted.make("fixture-proxy-bearer"),
                routeToken: undefined,
              },
              port: 3000,
            }),
        };

        // SAFETY: a ready preview's proxy asks its sandbox nothing but where its preview stands.
        const route = yield* previewRoute(
          Layer.succeed(AgentSandbox, preview as AgentSandboxService),
        );

        vi.spyOn(globalThis, "fetch").mockImplementation(
          async () =>
            new Response(null, {
              status: 502,
              headers: { [NOT_RUNNING_HEADER]: "1", [RELAYED_HEADER]: "1" },
            }),
        );
        yield* Effect.addFinalizer(() => Effect.sync(() => vi.restoreAllMocks()));

        const cookie = mintPreviewSession(
          SANDBOX,
          { userId: member, agentId },
          yield* Clock.currentTimeMillis,
        );

        const origin = previewOrigin(SANDBOX, { kind: PREVIEW_NAME_KIND.AGENT, agentId });

        const ask = (path: string, navigate: boolean) =>
          route(
            new Request(`${origin}${PREVIEW_LINK.PROXY_PATH}${path}`, {
              headers: {
                cookie: `${PREVIEW_LINK.COOKIE}=${cookie}`,
                ...(navigate && { "sec-fetch-mode": "navigate" }),
              },
            }),
          );

        const status = yield* ask(PREVIEW_LINK.STATUS_PATH, false);
        assert.deepEqual(yield* Effect.promise(() => status.json()), { ready: false });

        const page = yield* ask("/app.html?fixture=inbox", true);
        assert.equal(page.status, HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE);
        assert.ok(page.headers.has("retry-after"));
        assert.match(yield* Effect.promise(() => page.text()), /dev server/u);
      }),
  );
});
