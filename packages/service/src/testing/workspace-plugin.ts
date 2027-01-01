import { workspaceSeams } from "@repo/database/models/workspace-seams";
import {
  openMigratedPglite,
  sqlClientOverPglite,
  syncListenerOverPglite,
} from "@repo/database/testing";
import { testRedis } from "@repo/database/testing/redis";
import { betterAuth } from "better-auth";
import { makeSignature } from "better-auth/crypto";
import {
  admin,
  bearer,
  type DefaultOrganizationPlugin,
  organization as organizationPlugin,
} from "better-auth/plugins";
import { drizzle } from "drizzle-orm/pglite";
import { type Cause, Effect, Layer, Option, type Scope } from "effect";
import { workspaceDeletionSteps } from "../accounts/deletion-hooks.js";
import { authDatabaseAdapter } from "../auth/auth-database.js";
import {
  ADMIN_OPTIONS,
  DISABLED_AUTH_PATHS,
  ORGANIZATION_OPTIONS,
  SESSION_BEARER,
  SESSION_COOKIE_CACHE,
  workspaceDeletion,
} from "../auth/auth-policy.js";
import { supportAccess } from "../auth/support-access.js";

const SECRET = "workspace-plugin-test-secret-with-enough-length";

const WORKSPACE_ORGANIZATION_OPTIONS = {
  ...ORGANIZATION_OPTIONS,
  organizationHooks: workspaceDeletion(workspaceDeletionSteps),
};

type WorkspacePlugins = [
  DefaultOrganizationPlugin<typeof WORKSPACE_ORGANIZATION_OPTIONS>,
  ReturnType<typeof bearer>,
  ReturnType<typeof admin<typeof ADMIN_OPTIONS>>,
  ReturnType<typeof supportAccess>,
];

const WORKSPACE_PLUGINS: WorkspacePlugins = [
  organizationPlugin(WORKSPACE_ORGANIZATION_OPTIONS),
  bearer(SESSION_BEARER),
  admin(ADMIN_OPTIONS),
  supportAccess(),
];

function workspaceAuth(client: Awaited<ReturnType<typeof openMigratedPglite>>) {
  return betterAuth({
    database: authDatabaseAdapter(drizzle({ client })),
    baseURL: "http://127.0.0.1",
    secret: SECRET,
    session: SESSION_COOKIE_CACHE,
    disabledPaths: [...DISABLED_AUTH_PATHS],
    plugins: WORKSPACE_PLUGINS,
  });
}

function workspaceDatabase(client: Awaited<ReturnType<typeof openMigratedPglite>>) {
  return Layer.merge(
    Layer.provideMerge(syncListenerOverPglite, sqlClientOverPglite(client)),
    testRedis,
  );
}

export interface WorkspacePlugin {
  readonly api: ReturnType<typeof workspaceAuth>["api"];
  readonly seams: ReturnType<typeof workspaceSeams>;
  readonly resolveSessionUserId: (request: {
    headers: Headers;
  }) => Effect.Effect<Option.Option<string>, Cause.UnknownError>;
  readonly sessionBearerOf: (userId: string) => Effect.Effect<string>;
  readonly sessionCookieOf: (userId: string) => Effect.Effect<string>;
  readonly database: ReturnType<typeof workspaceDatabase>;
}

export const openWorkspacePlugin: Effect.Effect<WorkspacePlugin, never, Scope.Scope> = Effect.gen(
  function* () {
    const client = yield* Effect.acquireRelease(Effect.promise(openMigratedPglite), (opened) =>
      Effect.promise(() => opened.close()),
    );

    const plugin = workspaceAuth(client);

    const signedSessionOf = async (userId: string) => {
      const context = await plugin.$context;
      const session = await context.internalAdapter.createSession(userId);

      return { context, signed: `${session.token}.${await makeSignature(session.token, SECRET)}` };
    };

    const sessionBearerOf = (userId: string) =>
      Effect.promise(async () => (await signedSessionOf(userId)).signed);

    const sessionCookieOf = (userId: string) =>
      Effect.promise(async () => {
        const { context, signed } = await signedSessionOf(userId);

        return `${context.authCookies.sessionToken.name}=${encodeURIComponent(signed)}`;
      });

    const resolveSessionUserId = (request: { headers: Headers }) =>
      Effect.tryPromise(async () => {
        const session = await plugin.api.getSession({ headers: request.headers });

        return Option.fromNullishOr(session?.user.id);
      });

    return {
      api: plugin.api,
      seams: workspaceSeams(plugin.api),
      resolveSessionUserId,
      sessionBearerOf,
      sessionCookieOf,
      database: workspaceDatabase(client),
    };
  },
);
