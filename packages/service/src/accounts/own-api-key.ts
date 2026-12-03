import { readAccountAccess } from "@repo/database/models/account-store";
import {
  openProviderKey,
  PROVIDER_KEY_UNREADABLE,
  type ProviderKeyUnreadable,
  parseKeyRing,
} from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows } from "@repo/database/models/provider-key-store";
import type { TaskStoreEffect } from "@repo/database/models/task-store";
import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";
import { PROVIDER_KEY_KIND, type ProviderKeyProvider } from "@repo/features/provider-key-wire";
import { Effect, Redacted, Result } from "effect";
import { isAdminRole } from "../admin/admin-access.js";
import type { HostedEnvironmentValues, PreviewApiKeys } from "../environment.js";

export type OwnApiKey = Redacted.Redacted | ProviderKeyUnreadable | undefined;

export type AccountKeyEnvironment = Pick<
  HostedEnvironmentValues,
  "providerKeyEncryptionKeys" | "previewApiKeys"
>;

/**
 * The environment a launch on the machine given opens the account's key
 * under: a Preview's stand-in key is ours, so it is handed to no member's
 * own machine, and a local agent's launch opens the account's own key alone.
 */
export function keyEnvironmentOn(
  machine: AgentMachineKind | undefined,
  environment: AccountKeyEnvironment,
): AccountKeyEnvironment {
  return machine === AGENT_MACHINE.DEVICE ? { ...environment, previewApiKeys: {} } : environment;
}

export function previewKeysOf(
  userId: string,
  environment: Pick<AccountKeyEnvironment, "previewApiKeys">,
): TaskStoreEffect<PreviewApiKeys> {
  const keys = environment.previewApiKeys;

  if (Object.keys(keys).length === 0) return Effect.succeed(keys);

  return Effect.map(readAccountAccess(userId), (access) => (isAdminRole(access.role) ? keys : {}));
}

function openedOwnKey(
  userId: string,
  provider: ProviderKeyProvider,
  ring: Redacted.Redacted | undefined,
  keyId: string | undefined,
): TaskStoreEffect<OwnApiKey> {
  return Effect.map(listProviderKeyRows(userId, PROVIDER_KEY_KIND.API_KEY), (rows) => {
    const provided = rows.filter((each) => each.provider === provider);
    const row = provided.find((each) => each.id === keyId) ?? provided[0];

    if (row === undefined) return undefined;
    const parsed = ring === undefined ? undefined : parseKeyRing(ring);

    if (parsed === undefined || Result.isFailure(parsed)) return PROVIDER_KEY_UNREADABLE;

    const opened = openProviderKey(
      parsed.success,
      { userId, provider, kind: PROVIDER_KEY_KIND.API_KEY },
      row,
    );

    return Result.isFailure(opened) ? PROVIDER_KEY_UNREADABLE : opened.success;
  });
}

export function ownApiKeyOf(
  userId: string,
  provider: ProviderKeyProvider,
  environment: AccountKeyEnvironment,
  keyId?: string,
): TaskStoreEffect<OwnApiKey> {
  return Effect.gen(function* () {
    const own = yield* openedOwnKey(userId, provider, environment.providerKeyEncryptionKeys, keyId);

    if (Redacted.isRedacted(own)) return own;
    const standIns = yield* previewKeysOf(userId, environment);

    return standIns[provider] ?? own;
  });
}
