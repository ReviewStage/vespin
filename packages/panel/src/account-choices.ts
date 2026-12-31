import { signedInAccountId } from "@repo/credentials/snapshot";
import { agentDefaultOf } from "@repo/features/account-preferences-live";
import type { ModelChoice } from "@repo/features/models-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { hostsQuery, providerKeysQuery, useRead, useTransportLiveRead } from "@repo/host/react";
import { useQuery } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useRef } from "react";
import { useKeptChoice } from "./desktop/chosen-workspace.js";
import {
  accountPreferencesQuery,
  modelsQuery,
  retryLiveRead,
  useHeld,
  useLiveRead,
} from "./live-reads.js";
import { selectAccount, selectListedTasks, useAppStateSlice } from "./use-app-state.js";

export interface DrawnAgentDefault {
  readonly choice: ModelChoice | undefined;
  readonly failed: boolean;
  readonly error: unknown;
  readonly retry: () => Promise<void>;
}

function useAccountKey(): string | undefined {
  return signedInAccountId(useAppStateSlice(selectAccount));
}

const NO_WORKSPACES: readonly Workspace[] = [];

const PreferencesWorkspaceContext = createContext<string | undefined>(undefined);

export const PreferencesWorkspaceProvider = PreferencesWorkspaceContext.Provider;

const selectWorkspaces = (state: AppStateSnapshot): readonly Workspace[] =>
  selectListedTasks(state).workspaces;

export function usePreferencesWorkspace(): string | undefined {
  const told = useContext(PreferencesWorkspaceContext);
  const listed = useKeptChoice(useAppStateSlice(selectWorkspaces) ?? NO_WORKSPACES)?.id;

  return told ?? listed;
}

export function useAccountPreferencesQuery() {
  return accountPreferencesQuery(useAccountKey(), usePreferencesWorkspace());
}

export function useAccountPreferences() {
  return useQuery(useAccountPreferencesQuery());
}

export function useAccountPreferencesRead() {
  const accountId = useAccountKey();
  const workspaceId = usePreferencesWorkspace();

  const retry = useCallback(
    () => retryLiveRead(accountPreferencesQuery(accountId, workspaceId)).catch(() => undefined),
    [accountId, workspaceId],
  );

  return { held: useHeld(accountPreferencesQuery(accountId, workspaceId)), retry };
}

function sameHosts(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((id, at) => id === other[at]);
}

function useModelsFollowHosts(
  accountId: string | undefined,
  readModels: () => Promise<void>,
): void {
  const hosts = heldValue(useRead(hostsQuery(accountId)))?.hosts;
  const seen = useRef<readonly string[] | undefined>(undefined);
  useEffect(() => {
    if (hosts === undefined) return;

    const ids = hosts
      .filter((host) => host.calledIn !== false)
      .map((host) => host.id)
      .sort();

    const before = seen.current;
    seen.current = ids;

    if (before !== undefined && !sameHosts(before, ids)) void readModels();
  }, [hosts, readModels]);
}

export function useOfferedModelsQuery() {
  return modelsQuery(useAccountKey(), usePreferencesWorkspace());
}

export function useProviderKeys(workspaceId: string | undefined) {
  return useTransportLiveRead(providerKeysQuery(useAccountKey(), workspaceId));
}

export function useOfferedModels(drawing = true) {
  const accountId = useAccountKey();
  const held = drawing ? accountId : undefined;
  const models = useLiveRead(modelsQuery(held, usePreferencesWorkspace()));
  useModelsFollowHosts(held, models.retry);

  return models;
}

export function useAgentDefault(): DrawnAgentDefault {
  const { held: preferences, retry: retryPreferences } = useAccountPreferencesRead();
  const { held: models, retry: retryModels } = useOfferedModels();
  const kept = heldValue(preferences);
  const rows = heldValue(models);

  const read =
    models.standing === HELD_STANDING.NEVER_FAILED
      ? { failed: true as const }
      : rows === undefined
        ? {}
        : { rows };

  const choice = kept === undefined ? undefined : agentDefaultOf(kept.agent, read);

  const retry = useCallback(
    () => Promise.all([retryPreferences(), retryModels()]).then(() => undefined),
    [retryPreferences, retryModels],
  );

  return {
    choice,
    failed: preferences.standing === HELD_STANDING.NEVER_FAILED,
    error: preferences,
    retry,
  };
}
