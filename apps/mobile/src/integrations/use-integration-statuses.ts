import { serverStandings } from "@repo/features/agent-servers-model";
import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import {
  nextSignInDeadline,
  type SignIns,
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
import { useEffect, useSyncExternalStore } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useIntegrationsRead } from "./signed-in-workspace.js";

const ledgerOf = signInLedgers(Date.now);

const NO_ACCOUNTS: readonly IntegrationAccount[] = [];

const NO_PROVIDERS: readonly IntegrationProvider[] = [];

export interface IntegrationStatuses {
  readonly workspaceId: string | undefined;
  readonly answer: IntegrationStatusesAnswer | undefined;
  readonly readFailed: boolean;
  readonly statusOf: (server: string) => IntegrationStatus | undefined;
  readonly accountsOf: (provider: IntegrationProvider) => readonly IntegrationAccount[];
  readonly canAdd: (provider: IntegrationProvider) => boolean;
  readonly listed: (server: string) => boolean;
  readonly signIns: SignIns;
  readonly signInBegun: (server: string) => void;
  readonly cancelSignIn: (server: string) => Promise<boolean>;
}

export function useIntegrationStatuses(active = true): IntegrationStatuses {
  const acts = useHostActs();
  const { accountId, workspaceId, held } = useIntegrationsRead(active);
  const answer = held?.rows;
  const ledger = ledgerOf(accountId, workspaceId);
  const signIns = useSyncExternalStore(ledger.subscribe, ledger.signIns);

  useEffect(() => {
    if (answer !== undefined) ledger.read(answer);
  }, [answer, ledger]);

  const deadline = nextSignInDeadline(signIns);
  useEffect(() => {
    if (deadline === undefined) return;
    const wait = setTimeout(ledger.deadlinePassed, Math.max(0, deadline - Date.now()));

    return () => clearTimeout(wait);
  }, [deadline, ledger]);

  const standing = answer === undefined ? undefined : serverStandings(answer);
  const statusOf = (server: string) => serverStatus(standing, signIns, server);

  return {
    workspaceId,
    answer,
    readFailed: held?.failed === true,
    statusOf,
    accountsOf: (provider) =>
      serverAccounts(provider, answer?.accounts ?? NO_ACCOUNTS, signIns, statusOf),
    canAdd: (provider) => (answer?.addable ?? NO_PROVIDERS).includes(provider),
    listed: (server) =>
      (answer?.accounts ?? NO_ACCOUNTS).some((account) => account.connection === server),
    signIns,
    signInBegun: ledger.begin,
    cancelSignIn: (server) =>
      ledger.cancel(server, (ask) =>
        acts[ACT_KIND.INTEGRATIONS_CANCEL]({
          ...ask,
          ...(workspaceId === undefined ? undefined : { workspaceId }),
        }),
      ),
  };
}
