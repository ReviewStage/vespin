import { memberDb } from "@repo/database/core/scoped-db";
import { readAccountAccess } from "@repo/database/models/account-store";
import {
  type KeyRing,
  openProviderKey,
  openWorkspaceProviderKey,
  PROVIDER_KEY_UNREADABLE,
  type ProviderKeyUnreadable,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import {
  listProviderKeyRows,
  listWorkspaceProviderKeyRows,
  type ProviderKeyRow,
} from "@repo/database/models/provider-key-store";
import type { TaskStoreEffect } from "@repo/database/models/task-store";
import {
  AGENT_CREDENTIAL_SOURCE,
  AGENT_KIND,
  AGENT_MACHINE,
  type AgentCredentialSource,
  type AgentKind,
} from "@repo/features/agent-wire";
import { GATEWAY_REACH, gatewayReach, gatewayThroughHost } from "@repo/features/gateway-base-url";
import { PROVIDER_KEY_KIND, type ProviderKeyProvider } from "@repo/features/provider-key-wire";
import { Effect, type Redacted, Result } from "effect";
import { isAdminRole } from "../admin/admin-access.js";
import type { SandboxedAgent } from "../agents/machine/in-sandbox.js";
import type { HostedEnvironmentValues, PreviewApiKeys } from "../environment.js";

export type OwnApiKey = Redacted.Redacted | ProviderKeyUnreadable | undefined;

export type AccountKeyEnvironment = Pick<
  HostedEnvironmentValues,
  "providerKeyEncryptionKeys" | "previewApiKeys"
>;

export function keyEnvironmentOn(
  agent: SandboxedAgent,
  environment: AccountKeyEnvironment,
): AccountKeyEnvironment {
  return agent.machine === AGENT_MACHINE.DEVICE
    ? { ...environment, previewApiKeys: {} }
    : environment;
}

export function previewKeysOf(
  userId: string,
  environment: Pick<AccountKeyEnvironment, "previewApiKeys">,
): TaskStoreEffect<PreviewApiKeys> {
  const keys = environment.previewApiKeys;

  if (Object.keys(keys).length === 0) return Effect.succeed(keys);

  return Effect.map(Effect.flatMap(memberDb(userId), readAccountAccess), (access) =>
    isAdminRole(access.role) ? keys : {},
  );
}

export const GATEWAY_UNREACHED = "gateway-unreached";

type GatewayUnreached = typeof GATEWAY_UNREACHED;

export interface AgentApiKey {
  readonly key: Redacted.Redacted<string>;
  readonly baseUrl: string | undefined;
}

type OpenedKey = AgentApiKey | ProviderKeyUnreadable | GatewayUnreached | undefined;

type KeyAdmitted = (row: Pick<ProviderKeyRow, "baseUrl">) => boolean;

export function isOpened(own: OpenedKey): own is AgentApiKey {
  return own !== undefined && own !== PROVIDER_KEY_UNREADABLE && own !== GATEWAY_UNREACHED;
}

export const KEY_REACH = {
  CLOUD: "cloud",
  HOST_VM: "host-vm",
  MACHINE: "machine",
  NO_GATEWAY: "no-gateway",
} as const;

export type KeyReach = (typeof KEY_REACH)[keyof typeof KEY_REACH];

const STRAIGHT_TO_PROVIDER: KeyAdmitted = (row) => row.baseUrl === null;

const REACHED_FROM_CLOUD: KeyAdmitted = ({ baseUrl }) =>
  baseUrl === null ||
  (gatewayReach(baseUrl) === GATEWAY_REACH.CLOUD && new URL(baseUrl).port === "");

const REACHED: Record<KeyReach, KeyAdmitted> = {
  [KEY_REACH.CLOUD]: REACHED_FROM_CLOUD,
  [KEY_REACH.HOST_VM]: (row) =>
    REACHED_FROM_CLOUD(row) || (row.baseUrl !== null && gatewayThroughHost(row.baseUrl)),
  [KEY_REACH.MACHINE]: () => true,
  [KEY_REACH.NO_GATEWAY]: STRAIGHT_TO_PROVIDER,
};

export const API_KEY_LOOKUP = {
  ACCOUNT_ONLY: "account_only",
  ACCOUNT_THEN_WORKSPACE: "account_then_workspace",
  WORKSPACE_ONLY: "workspace_only",
} as const;

export type ApiKeyLookup = (typeof API_KEY_LOOKUP)[keyof typeof API_KEY_LOOKUP];

export function apiKeyLookupOf(agent?: {
  readonly kind?: AgentKind | undefined;
  readonly credentialSource?: AgentCredentialSource | undefined;
}): ApiKeyLookup {
  if (agent?.kind === AGENT_KIND.MANAGER) {
    return agent.credentialSource === AGENT_CREDENTIAL_SOURCE.WORKSPACE
      ? API_KEY_LOOKUP.WORKSPACE_ONLY
      : API_KEY_LOOKUP.ACCOUNT_ONLY;
  }

  return API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE;
}

export function openStoredProviderKey(
  ring: KeyRing,
  userId: string,
  row: ProviderKeyRow,
): Result.Result<Redacted.Redacted<string>, ProviderKeyUnreadable> {
  return row.userId === null
    ? openWorkspaceProviderKey(
        ring,
        { organizationId: row.organizationId, provider: row.provider },
        row,
      )
    : openProviderKey(ring, { userId, provider: row.provider, kind: row.kind }, row);
}

export function keyReachedFrom(reach: KeyReach): KeyAdmitted {
  return REACHED[reach];
}

function apiKeyRowsFor(
  userId: string,
  workspaceId: string,
  lookup: ApiKeyLookup,
): TaskStoreEffect<readonly ProviderKeyRow[]> {
  if (lookup === API_KEY_LOOKUP.ACCOUNT_ONLY) {
    return listProviderKeyRows(userId, workspaceId, PROVIDER_KEY_KIND.API_KEY);
  }

  if (lookup === API_KEY_LOOKUP.WORKSPACE_ONLY) {
    return listWorkspaceProviderKeyRows(workspaceId);
  }

  return Effect.map(
    Effect.all([
      listProviderKeyRows(userId, workspaceId, PROVIDER_KEY_KIND.API_KEY),
      listWorkspaceProviderKeyRows(workspaceId),
    ]),
    ([account, workspace]) => [...account, ...workspace],
  );
}

function openedOwnKey(
  userId: string,
  workspaceId: string,
  provider: ProviderKeyProvider,
  ring: Redacted.Redacted | undefined,
  keyId: string | undefined,
  admitted: KeyAdmitted,
  lookup: ApiKeyLookup,
): TaskStoreEffect<OpenedKey> {
  return Effect.map(apiKeyRowsFor(userId, workspaceId, lookup), (rows) => {
    const provided = rows.filter((each) => each.provider === provider);
    const named = provided.find((each) => each.id === keyId);

    if (named !== undefined && !admitted(named)) return GATEWAY_UNREACHED;
    const candidates = named === undefined ? provided.filter(admitted) : [named];

    if (candidates.length === 0) return provided.length === 0 ? undefined : GATEWAY_UNREACHED;
    const parsed = parseKeyRing(ring);

    if (Result.isFailure(parsed)) return PROVIDER_KEY_UNREADABLE;

    for (const row of candidates) {
      const opened = openStoredProviderKey(parsed.success, userId, row);

      if (Result.isSuccess(opened)) {
        return { key: opened.success, baseUrl: row.baseUrl ?? undefined };
      }
    }

    return PROVIDER_KEY_UNREADABLE;
  });
}

export function ownApiKeyOf(
  userId: string,
  workspaceId: string,
  provider: ProviderKeyProvider,
  environment: AccountKeyEnvironment,
  keyId?: string,
  lookup: ApiKeyLookup = API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
): TaskStoreEffect<OwnApiKey> {
  return Effect.gen(function* () {
    const standIn = (yield* previewKeysOf(userId, environment))[provider];

    if (standIn !== undefined) return standIn;

    const own = yield* openedOwnKey(
      userId,
      workspaceId,
      provider,
      environment.providerKeyEncryptionKeys,
      keyId,
      STRAIGHT_TO_PROVIDER,
      lookup,
    );

    if (isOpened(own)) return own.key;

    return own === PROVIDER_KEY_UNREADABLE ? own : undefined;
  });
}

export function agentApiKeyOf(
  userId: string,
  workspaceId: string,
  provider: ProviderKeyProvider,
  environment: AccountKeyEnvironment,
  reach: KeyReach,
  keyId: string | undefined,
  lookup: ApiKeyLookup,
): TaskStoreEffect<OpenedKey> {
  return Effect.gen(function* () {
    const standIn = (yield* previewKeysOf(userId, environment))[provider];

    if (standIn !== undefined) return { key: standIn, baseUrl: undefined };

    return yield* openedOwnKey(
      userId,
      workspaceId,
      provider,
      environment.providerKeyEncryptionKeys,
      keyId,
      keyReachedFrom(reach),
      lookup,
    );
  });
}
