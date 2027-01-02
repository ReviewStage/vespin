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
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { integrationsQuery, useTransportLiveRead } from "@repo/host/react";
import { effectServices, useWait } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { Clock, Context, Duration, Effect } from "effect";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { actMutation } from "./act-mutations.js";
import { useCurrentWorkspaceId } from "./current-workspace.js";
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

const selectOwner = ({ account }: AppStateSnapshot): string | undefined =>
  signedInAccountId(account);

const IntegrationStatusesContext = createContext<IntegrationStatuses | undefined>(undefined);

function useHeldStatuses(): IntegrationStatuses {
  const { mutateAsync: cancelIntegration } = useMutation(actMutation(ACT_KIND.INTEGRATIONS_CANCEL));
  const owner = useAppStateSlice(selectOwner);
  const currentWorkspace = useCurrentWorkspaceId();
  const workspaceId = owner === undefined ? undefined : currentWorkspace;
  const { held, retry } = useTransportLiveRead(integrationsQuery(workspaceId));
  const answer = heldValue(held);
  const [ledgerOf] = useState(() => signInLedgers(clockNow));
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
  const readFailed = held.standing === HELD_STANDING.NEVER_FAILED;
  const readError = held;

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
      read: retry,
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
    retry,
    ledger,
    cancelSignIn,
  ]);
}

function HeldStatuses({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <IntegrationStatusesContext value={useHeldStatuses()}>{children}</IntegrationStatusesContext>
  );
}

export function IntegrationStatusesProvider({ children }: { children: ReactNode }): ReactNode {
  const outer = useContext(IntegrationStatusesContext);
  const workspaceId = useCurrentWorkspaceId();

  if (outer !== undefined && outer.workspaceId === workspaceId) return children;

  return <HeldStatuses>{children}</HeldStatuses>;
}

export function useIntegrationStatuses(): IntegrationStatuses {
  const statuses = useContext(IntegrationStatusesContext);

  if (statuses === undefined) {
    throw new Error("useIntegrationStatuses is read outside IntegrationStatusesProvider.");
  }

  return statuses;
}
