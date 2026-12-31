import type { CimdOptions } from "@better-auth/cimd";
import type { ClientMetadataResourceFetch, OAuthOptions, Scope } from "@better-auth/oauth-provider";
import { DESKTOP_SESSION_CLIENT_ID } from "@repo/features/desktop-session-wire";
import { WORKSPACE_ROLE, type WorkspaceRole } from "@repo/features/workspace-wire";
import { EXCESS_KEYS } from "@repo/wire";
import type { AdminOptions } from "better-auth/plugins";
import type { GithubOptions } from "better-auth/social-providers";
import { Option, Schema } from "effect";
import { USER_ROLE } from "../admin/admin-access.js";
import { MEMBER_MCP_SCOPE } from "../member-mcp/resource.js";

export const LOGIN_PAGE = "/sign-in";

export const AUTH_BASE_PATH = "/api/auth";

export const OAUTH_PROVIDER_SCOPES = [
  "openid",
  "profile",
  "email",
  MEMBER_MCP_SCOPE.OFFLINE_ACCESS,
  MEMBER_MCP_SCOPE.MCP,
] as const;

export function oauthClientRegistration(): Pick<
  OAuthOptions<Scope[]>,
  | "allowDynamicClientRegistration"
  | "allowUnauthenticatedClientRegistration"
  | "clientRegistrationDefaultScopes"
  | "clientRegistrationAllowedScopes"
  | "enforcePerClientResources"
> {
  return {
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationDefaultScopes: [MEMBER_MCP_SCOPE.MCP, MEMBER_MCP_SCOPE.OFFLINE_ACCESS],
    clientRegistrationAllowedScopes: [],
    enforcePerClientResources: false,
  };
}

const MCP_METADATA_PROFILE = "mcp-2026-07-28" as const satisfies CimdOptions["metadataProfile"];

export function memberMcpClientDiscovery(
  fetchClientMetadataResource: ClientMetadataResourceFetch,
): CimdOptions {
  return { fetchClientMetadataResource, metadataProfile: MCP_METADATA_PROFILE };
}

export const AUTH_RATE_LIMIT = { enabled: true, storage: "database" } as const;

export const CLIENT_ADDRESS_HEADERS = ["x-real-ip", "x-forwarded-for"] as const;

export const GITHUB_SIGN_IN = {
  disableDefaultScope: true,
  mapProfileToUser: ({ login }) => ({ login }),
  getAccountFields: (_tokens, userInfo) => ("login" in userInfo ? { login: userInfo.login } : null),
} as const satisfies Partial<GithubOptions>;

export const ACCOUNT_TOKEN_STORAGE = {
  encryptOAuthTokens: true,
  updateAccountOnSignIn: true,
  additionalFields: { login: { type: "string", required: false } },
  accountLinking: { enabled: true, allowDifferentEmails: true },
} as const;

export const SUPPORT_ACCESS_PATH = {
  GRANT: "/support-access/grant",
  REVOKE: "/support-access/revoke",
} as const;

export const SUPPORT_ACCESS_GRANT_SECONDS = 7 * 24 * 60 * 60;

export function standingSupportAccess(until: Date | null | undefined, now: number): number | null {
  const end = until?.getTime();

  return end !== undefined && end > now ? end : null;
}

export const DISABLED_AUTH_PATHS = [
  "/token",
  "/get-access-token",
  "/refresh-token",
  "/organization/create",
  "/organization/update",
  "/organization/delete",
  "/delete-user/callback",
  "/organization/check-slug",
  "/organization/set-active",
  "/organization/add-member",
  "/organization/remove-member",
  "/organization/list-members",
  "/organization/get-active-member",
  "/organization/update-member-role",
  "/organization/leave",
  "/organization/invite-member",
  "/organization/list-invitations",
  "/organization/cancel-invitation",
  "/organization/reject-invitation",
  "/organization/list-user-invitations",
  "/organization/create-team",
  "/organization/update-team",
  "/organization/remove-team",
  "/organization/set-active-team",
  "/organization/add-team-member",
  "/organization/remove-team-member",
  "/organization/create-role",
  "/organization/update-role",
  "/organization/delete-role",
  "/electron/init-oauth-proxy",
  "/admin/set-role",
  "/admin/get-user",
  "/admin/create-user",
  "/admin/update-user",
  "/admin/list-users",
  "/admin/list-user-sessions",
  "/admin/unban-user",
  "/admin/ban-user",
  "/admin/revoke-user-session",
  "/admin/revoke-user-sessions",
  "/admin/remove-user",
  "/admin/set-user-password",
  "/admin/has-permission",
  SUPPORT_ACCESS_PATH.GRANT,
  SUPPORT_ACCESS_PATH.REVOKE,
] as const;

export const SESSION_BEARER = { requireSignature: true } as const;

export const SESSION_COOKIE_CACHE = {
  cookieCache: { enabled: true, maxAge: 60, strategy: "jwe" },
} as const;

export const ADMIN_OPTIONS = {
  adminRoles: [USER_ROLE.ADMIN],
  defaultRole: USER_ROLE.USER,
  impersonationSessionDuration: 60 * 60,
} satisfies AdminOptions;

export const DESKTOP_SESSION = { clientID: DESKTOP_SESSION_CLIENT_ID } as const;

const SERVER_ONLY_JSON = { type: "json", required: false, input: false, returned: false } as const;

export const USER_FIELDS = { preferences: SERVER_ONLY_JSON } as const;

export const ORGANIZATION_OPTIONS = {
  allowUserToCreateOrganization: false,
  requireEmailVerificationOnInvitation: true,
  schema: {
    member: { additionalFields: { preferences: SERVER_ONLY_JSON } },
    organization: {
      additionalFields: {
        settings: SERVER_ONLY_JSON,
        personalUserId: { type: "string", required: false, input: false, returned: false },
        lastTaskNumber: { type: "number", required: false, input: false, returned: false },
        githubApprovalRequest: { type: "json", required: false, input: false, returned: false },
      },
    },
  },
} as const;

export interface OrganizationDeletionApi {
  listOrganizations(input: { headers: Headers }): Promise<readonly { id: string }[]>;
  listMembers(input: {
    headers: Headers;
    query: {
      organizationId: string;
      filterField?: "role";
      filterValue?: WorkspaceRole;
      sortBy?: "createdAt";
      sortDirection?: "asc";
      limit?: number;
    };
  }): Promise<{ members: readonly { id: string; userId: string }[]; total: number }>;
  hasPermission(input: {
    headers: Headers;
    body: { organizationId: string; permissions: { organization: ["delete"] } };
  }): Promise<{ success: boolean }>;
  updateMemberRole(input: {
    headers: Headers;
    body: { organizationId: string; memberId: string; role: typeof WORKSPACE_ROLE.OWNER };
  }): Promise<object | null>;
  deleteOrganization(input: {
    headers: Headers;
    body: { organizationId: string };
  }): Promise<object | null>;
}

export interface AccountDeletionSteps<Pending> {
  readonly before: (userId: string) => Promise<Pending>;
  readonly claim: (userId: string, organizationId: string) => Promise<void>;
  readonly leaveShared: (userId: string, organizationId: string) => Promise<void>;
  readonly leaveAgents: (userId: string) => Promise<void>;
  readonly after: (userId: string, pending: Pending) => Promise<void>;
}

interface Leaving {
  readonly api: OrganizationDeletionApi;
  readonly headers: Headers;
  readonly userId: string;
  readonly organizationId: string;
}

type Permissions = { organization: ["delete"] };

async function deleteAlone<Pending>(
  { api, headers, userId, organizationId }: Leaving,
  steps: AccountDeletionSteps<Pending>,
) {
  const permissions: Permissions = { organization: ["delete"] };
  const { success } = await api.hasPermission({ headers, body: { organizationId, permissions } });

  if (!success) await steps.claim(userId, organizationId);
  await api.deleteOrganization({ headers, body: { organizationId } });
}

async function longestStanding({ api, headers, organizationId }: Leaving, role: WorkspaceRole) {
  const { members } = await api.listMembers({
    headers,
    query: {
      organizationId,
      filterField: "role",
      filterValue: role,
      sortBy: "createdAt",
      sortDirection: "asc",
      limit: 1,
    },
  });

  return members[0];
}

async function handOver(leaving: Leaving) {
  const { api, headers, userId, organizationId } = leaving;

  const owners = await api.listMembers({
    headers,
    query: { organizationId, filterField: "role", filterValue: WORKSPACE_ROLE.OWNER },
  });

  if (owners.total !== 1 || owners.members[0]?.userId !== userId) return;

  const heir =
    (await longestStanding(leaving, WORKSPACE_ROLE.ADMIN)) ??
    (await longestStanding(leaving, WORKSPACE_ROLE.MEMBER));

  if (heir === undefined) return;
  await api.updateMemberRole({
    headers,
    body: { organizationId, memberId: heir.id, role: WORKSPACE_ROLE.OWNER },
  });
}

export function accountDeletion<Pending>(
  api: () => OrganizationDeletionApi,
  steps: AccountDeletionSteps<Pending>,
) {
  const pending = new WeakMap<Request, Pending>();

  return {
    enabled: true,
    beforeDelete: async (user: { id: string }, request?: Request) => {
      if (request === undefined) throw new Error("An account is deleted only at /delete-user.");
      pending.set(request, await steps.before(user.id));
      const { headers } = request;

      for (const { id: organizationId } of await api().listOrganizations({ headers })) {
        const leaving = { api: api(), headers, userId: user.id, organizationId };
        const { total } = await leaving.api.listMembers({ headers, query: { organizationId } });

        if (total === 1) await deleteAlone(leaving, steps);
        else {
          await handOver(leaving);
          await steps.leaveShared(user.id, organizationId);
        }
      }

      await steps.leaveAgents(user.id);
    },
    afterDelete: async (user: { id: string }, request?: Request) => {
      const read = request === undefined ? undefined : pending.get(request);

      if (read !== undefined) await steps.after(user.id, read);
    },
  };
}

export interface WorkspaceDeletionSteps<Pending> {
  readonly before: (organizationId: string, userId: string) => Promise<Pending>;
  readonly after: (pending: Pending) => Promise<void>;
}

export function workspaceDeletion<Pending>(steps: WorkspaceDeletionSteps<Pending>) {
  const pending = new Map<string, Pending>();

  return {
    beforeDeleteOrganization: async ({
      organization,
      user,
    }: {
      organization: { id: string };
      user: { id: string };
    }) => {
      pending.set(organization.id, await steps.before(organization.id, user.id));
    },
    afterDeleteOrganization: async ({ organization }: { organization: { id: string } }) => {
      const read = pending.get(organization.id);
      pending.delete(organization.id);

      if (read !== undefined) await steps.after(read);
    },
  };
}

export const JWT_KEY_STORAGE = {
  jwks: {
    disablePrivateKeyEncryption: false,
  },
} as const;

export function denyOAuthClientPrivileges(): false {
  return false;
}

export function denyOAuthResourcePrivileges(): false {
  return false;
}

export const USER_INFO_CLIENT_CLAIM = "client_id";

const readTokenClient = Schema.decodeUnknownOption(
  Schema.Struct({
    client_id: Schema.optionalKey(Schema.String),
    azp: Schema.optionalKey(Schema.String),
  }),
  { onExcessProperty: EXCESS_KEYS.DROP },
);

type TokenClientClaim = { readonly [USER_INFO_CLIENT_CLAIM]?: string };

export function tokenClientClaim({ jwt }: { readonly jwt: object }): TokenClientClaim {
  const client = Option.match(readTokenClient(jwt), {
    onNone: () => undefined,
    onSome: (token) => token.client_id ?? token.azp,
  });

  return client === undefined ? {} : { [USER_INFO_CLIENT_CLAIM]: client };
}
