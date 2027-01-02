import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { electron } from "@better-auth/electron";
import { oauthProvider } from "@better-auth/oauth-provider";
import { redisFromEnvironment } from "@repo/database/core/redis";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import {
  admin,
  bearer,
  type DefaultOrganizationPlugin,
  jwt,
  lastLoginMethod,
  oAuthProxy,
  organization,
} from "better-auth/plugins";
import { Effect, Logger, ManagedRuntime, Redacted } from "effect";
import { accountDeletionSteps, workspaceDeletionSteps } from "../accounts/deletion-hooks.js";
import { authDatabaseHooks, authOrganizationHooks } from "./auth-counts.js";
import { authDatabase, authDatabaseAdapter } from "./auth-database.js";
import {
  type AuthSecrets,
  authDeployment,
  authSecrets,
  type SocialClient,
} from "./auth-deployment.js";
import {
  ACCOUNT_TOKEN_STORAGE,
  ADMIN_OPTIONS,
  AUTH_BASE_PATH,
  accountDeletion,
  CLIENT_ADDRESS_HEADERS,
  DESKTOP_SESSION,
  DISABLED_AUTH_PATHS,
  denyOAuthClientPrivileges,
  denyOAuthResourcePrivileges,
  GITHUB_SIGN_IN,
  JWT_KEY_STORAGE,
  LOGIN_PAGE,
  memberMcpClientDiscovery,
  OAUTH_PROVIDER_SCOPES,
  ORGANIZATION_OPTIONS,
  type OrganizationDeletionApi,
  oauthClientRegistration,
  SESSION_BEARER,
  SESSION_COOKIE_CACHE,
  tokenClientClaim,
  USER_FIELDS,
  workspaceDeletion,
} from "./auth-policy.js";
import { redisRateLimitStorage } from "./auth-rate-limit.js";
import { CLI_OAUTH_CLIENT, DESKTOP_OAUTH_CLIENT, IOS_OAUTH_CLIENT } from "./oauth-clients.js";
import { OFFLINE_TOKEN_ROTATION, offlineTokensOutliveSession } from "./offline-tokens.js";
import { supportAccess } from "./support-access.js";

const deployment = authDeployment(process.env);
const secrets = authSecrets(process.env);

if (secrets.sessionSecret === undefined) {
  Effect.runSync(
    Effect.logError("the auth service will refuse every request").pipe(
      Effect.annotateLogs({ reason: "session_secret_missing" }),
      Effect.provide(Logger.layer([Logger.consoleJson])),
    ),
  );
}

const refuseWithoutSessionSecret = createAuthMiddleware(async () => {
  if (secrets.sessionSecret !== undefined) return;
  throw new APIError("SERVICE_UNAVAILABLE", {
    message: "The auth service is not configured on this deployment.",
  });
});

function socialProvider(client: SocialClient) {
  return {
    clientId: client.clientId,
    clientSecret: client.clientSecret === undefined ? "" : Redacted.value(client.clientSecret),
  };
}

function socialProviders(registered: Pick<AuthSecrets, "google" | "github">) {
  return {
    google: { ...socialProvider(registered.google), scope: ["email", "profile"] },
    github: { ...socialProvider(registered.github), ...GITHUB_SIGN_IN },
  };
}

const OAUTH_PROXY_OPTIONS = {
  productionURL: deployment.productionURL,
  secret: deployment.proxySecret,
};

const LAST_LOGIN_METHOD_OPTIONS = { storeInDatabase: true };

const OAUTH_PROVIDER_OPTIONS = {
  loginPage: LOGIN_PAGE,
  consentPage: "/consent",
  ...oauthClientRegistration(),
  clientPrivileges: denyOAuthClientPrivileges,
  cachedTrustedClients: new Set([
    DESKTOP_OAUTH_CLIENT.id,
    CLI_OAUTH_CLIENT.id,
    IOS_OAUTH_CLIENT.id,
  ]),
  accessTokenExpiresIn: 60 * 60,
  customUserInfoClaims: tokenClientClaim,
  ...OFFLINE_TOKEN_ROTATION,
  scopes: [...OAUTH_PROVIDER_SCOPES],
  resourcePrivileges: denyOAuthResourcePrivileges,
};

const ORGANIZATION_PLUGIN_OPTIONS = {
  ...ORGANIZATION_OPTIONS,
  organizationHooks: { ...authOrganizationHooks, ...workspaceDeletion(workspaceDeletionSteps) },
};

type AuthPlugins = [
  ReturnType<typeof oAuthProxy<typeof OAUTH_PROXY_OPTIONS>>,
  ReturnType<typeof jwt<typeof JWT_KEY_STORAGE>>,
  ReturnType<typeof lastLoginMethod<typeof LAST_LOGIN_METHOD_OPTIONS>>,
  ReturnType<typeof oauthProvider<typeof OAUTH_PROVIDER_OPTIONS>>,
  ReturnType<typeof offlineTokensOutliveSession>,
  ReturnType<typeof cimd>,
  DefaultOrganizationPlugin<typeof ORGANIZATION_PLUGIN_OPTIONS>,
  ReturnType<typeof electron>,
  ReturnType<typeof bearer>,
  ReturnType<typeof admin<typeof ADMIN_OPTIONS>>,
  ReturnType<typeof supportAccess>,
];

const AUTH_PLUGINS: AuthPlugins = [
  oAuthProxy(OAUTH_PROXY_OPTIONS),
  jwt(JWT_KEY_STORAGE),
  lastLoginMethod(LAST_LOGIN_METHOD_OPTIONS),
  oauthProvider(OAUTH_PROVIDER_OPTIONS),
  offlineTokensOutliveSession(),
  cimd(memberMcpClientDiscovery(fetchClientMetadataResource)),
  organization(ORGANIZATION_PLUGIN_OPTIONS),
  electron(DESKTOP_SESSION),
  bearer(SESSION_BEARER),
  admin(ADMIN_OPTIONS),
  supportAccess(),
];

const redis = ManagedRuntime.make(redisFromEnvironment);

export const auth = betterAuth({
  appName: PRODUCT_NAME,
  baseURL: deployment.baseURL,
  basePath: AUTH_BASE_PATH,
  trustedOrigins: deployment.trustedOrigins,
  secret: secrets.sessionSecret === undefined ? undefined : Redacted.value(secrets.sessionSecret),
  hooks: { before: refuseWithoutSessionSecret },
  database: authDatabaseAdapter(authDatabase),
  databaseHooks: authDatabaseHooks,
  account: ACCOUNT_TOKEN_STORAGE,
  user: {
    additionalFields: USER_FIELDS,
    deleteUser: accountDeletion((): OrganizationDeletionApi => auth.api, accountDeletionSteps),
  },
  session: SESSION_COOKIE_CACHE,
  rateLimit: {
    enabled: deployment.rateLimited,
    customStorage: redisRateLimitStorage((effect) => redis.runPromise(effect)),
  },
  advanced: { ipAddress: { ipAddressHeaders: [...CLIENT_ADDRESS_HEADERS] } },
  disabledPaths: [...DISABLED_AUTH_PATHS],
  socialProviders: socialProviders(secrets),
  plugins: AUTH_PLUGINS,
});
