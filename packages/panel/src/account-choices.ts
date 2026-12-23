import { signedInAccountId } from "@repo/credentials/snapshot";
import { agentDefaultOf } from "@repo/features/account-preferences-live";
import type { ModelChoice } from "@repo/features/models-wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useRef } from "react";
import { useKeptChoice } from "./desktop/chosen-workspace.js";
import {
  accountPreferencesQuery,
  accountPreferencesRetryMutation,
  hostsQuery,
  modelsQuery,
  modelsRetryMutation,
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

const PreferencesWorkspaceContext = createContext<string | undefined>(undefined);

export const PreferencesWorkspaceProvider = PreferencesWorkspaceContext.Provider;

export function usePreferencesWorkspace(): string | undefined {
  const told = useContext(PreferencesWorkspaceContext);
  const listed = useKeptChoice(useAppStateSlice(selectListedTasks)?.workspaces ?? [])?.id;

  return told ?? listed;
}

export function useAccountPreferencesQuery() {
  return accountPreferencesQuery(useAccountKey(), usePreferencesWorkspace());
}

export function useAccountPreferences() {
  return useQuery(useAccountPreferencesQuery());
}

function sameHosts(one: readonly string[], other: readonly string[]): boolean {
  return one.length === other.length && one.every((id, at) => id === other[at]);
}

function useModelsFollowHosts(accountId: string | undefined): void {
  const hosts = useQuery(hostsQuery(accountId)).data?.hosts;
  const { mutate: askAgain } = useMutation(modelsRetryMutation());
  const seen = useRef<readonly string[] | undefined>(undefined);
  useEffect(() => {
    if (hosts === undefined) return;

    const ids = hosts
      .filter((host) => host.calledIn !== false)
      .map((host) => host.id)
      .sort();

    const before = seen.current;
    seen.current = ids;

    if (before !== undefined && !sameHosts(before, ids)) askAgain();
  }, [hosts, askAgain]);
}

export function useOfferedModels(drawing = true) {
  const accountId = useAccountKey();
  const held = drawing ? accountId : undefined;
  useModelsFollowHosts(held);

  return useQuery(modelsQuery(held, usePreferencesWorkspace()));
}

export function useAgentDefault(): DrawnAgentDefault {
  const preferences = useAccountPreferences();
  const models = useOfferedModels();
  const { mutateAsync: retryPreferences } = useMutation(accountPreferencesRetryMutation());
  const { mutateAsync: retryModels } = useMutation(modelsRetryMutation());

  const read = models.isError
    ? { failed: true as const }
    : models.data === undefined
      ? {}
      : { rows: models.data };

  const choice =
    preferences.data === undefined ? undefined : agentDefaultOf(preferences.data.agent, read);

  const retry = useCallback(
    () => Promise.allSettled([retryPreferences(), retryModels()]).then(() => undefined),
    [retryPreferences, retryModels],
  );

  return { choice, failed: preferences.isError, error: preferences.error, retry };
}
