import { signedInAccountId } from "@repo/credentials/snapshot";
import { serverStandings } from "@repo/features/agent-servers-model";
import {
  nextSignInDeadline,
  type SignIn,
  serverAccounts,
  serverStatus,
} from "@repo/features/integration-sign-in";
import { signInLedgers } from "@repo/features/integration-sign-in-ledger";
import type {
  IntegrationAccount,
  IntegrationProvider,
  IntegrationStatus,
} from "@repo/features/integration-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { effectServices, useWait } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Clock, Context, Duration, Effect } from "effect";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { actMutation } from "./act-mutations.js";
import { useCurrentWorkspaceId } from "./current-workspace.js";
import { integrationsQuery, integrationsRetryMutation } from "./live-reads.js";
import { useAppStateSlice } from "./use-app-state.js";

export interface IntegrationStatuses {
  readonly workspaceId: string | undefined;
  readonly loaded: boolean;
  readonly statusOf: (server: string) => IntegrationStatus | undefined;
  readonly accountsOf: (provider: IntegrationProvider) => readonly IntegrationAccount[];
  readonly canAdd: (provider: IntegrationProvider) => boolean;
  readonly listed: (server: string) => boolean;
  readonly signInOf: (server: string) => SignIn | undefined;
  readonly readFailed: boolean;
  readonly readError: unknown;
  readonly read: () => Promise<void>;
  readonly signInBegun: (server: string) => void;
  readonly cancelSignIn: (server: string) => Promise<boolean>;
}

const NO_ACCOUNTS: readonly IntegrationAccount[] = [];

const NO_PROVIDERS: readonly IntegrationProvider[] = [];

function untilDeadline(deadline: number, passed: () => void): Effect.Effect<void> {
  return Effect.flatMap(Clock.currentTimeMillis, (now) =>
    Effect.andThen(Effect.sleep(Duration.millis(Math.max(0, deadline - now))), Effect.sync(passed)),
  );
}

function clockNow(): number {
  return Context.get(effectServices.state, Clock.Clock).currentTimeMillisUnsafe();
}

const ledgerOf = signInLedgers(clockNow);

const selectOwner = ({ account }: AppStateSnapshot): string | undefined =>
  signedInAccountId(account);

export function useIntegrationStatuses(): IntegrationStatuses {
  const { mutateAsync: cancelIntegration } = useMutation(actMutation(ACT_KIND.INTEGRATIONS_CANCEL));
  const owner = useAppStateSlice(selectOwner);
  const currentWorkspace = useCurrentWorkspaceId();
  const workspaceId = owner === undefined ? undefined : currentWorkspace;
  const held = useQuery(integrationsQuery(workspaceId));
  const { mutateAsync: retryIntegrations } = useMutation(integrationsRetryMutation());
  const answer = held.data;
  const ledger = ledgerOf(owner, workspaceId);
  const signIns = useSyncExternalStore(ledger.subscribe, ledger.signIns);
  const wait = useWait();

  useEffect(() => {
    if (answer !== undefined) ledger.read(answer);
  }, [answer, ledger]);

  const deadline = nextSignInDeadline(signIns);
  useEffect(() => {
    if (deadline !== undefined) wait.start(untilDeadline(deadline, ledger.deadlinePassed));
  }, [deadline, ledger, wait]);

  const standing = useMemo(
    () => (answer === undefined ? undefined : serverStandings(answer)),
    [answer],
  );

  const cancelSignIn = useCallback(
    (server: string) =>
      ledger.cancel(server, (ask) =>
        cancelIntegration({
          ...ask,
          ...(workspaceId === undefined ? undefined : { workspaceId }),
        }),
      ),
    [cancelIntegration, ledger, workspaceId],
  );

  const accounts = answer?.accounts ?? NO_ACCOUNTS;
  const addable = answer?.addable ?? NO_PROVIDERS;
  const readFailed = held.isError;
  const readError = held.error;

  return useMemo((): IntegrationStatuses => {
    const statusOf = (server: string) => serverStatus(standing, signIns, server);

    return {
      workspaceId,
      loaded: standing !== undefined,
      statusOf,
      listed: (server) => accounts.some((account) => account.connection === server),
      accountsOf: (provider) => serverAccounts(provider, accounts, signIns, statusOf),
      canAdd: (provider) => addable.includes(provider),
      signInOf: (server) => signIns.get(server),
      readFailed,
      readError,
      read: () =>
        (workspaceId === undefined ? Promise.resolve() : retryIntegrations({ workspaceId })).then(
          () => undefined,
          () => undefined,
        ),
      signInBegun: ledger.begin,
      cancelSignIn,
    };
  }, [
    workspaceId,
    standing,
    signIns,
    accounts,
    addable,
    readFailed,
    readError,
    retryIntegrations,
    ledger,
    cancelSignIn,
  ]);
}
