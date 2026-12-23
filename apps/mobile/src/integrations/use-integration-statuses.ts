import { serverStandings } from "@repo/features/agent-servers-model";
import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import {
  nextSignInDeadline,
  type ServerStanding,
  type SignIn,
  type SignIns,
  serverAccounts,
  serverStatus,
  signInBegun,
  signInByGitHub,
  signInCanceled,
  signInsAfterRead,
} from "@repo/features/integration-sign-in";
import {
  INTEGRATION_STATUS,
  type IntegrationAccount,
  type IntegrationProvider,
  type IntegrationStatus,
  integrationConnectionOf,
} from "@repo/features/integration-wire";
import { ACT_KIND } from "@repo/host/acts";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useIntegrationsRead } from "./signed-in-workspace.js";

const NO_SIGN_INS: SignIns = new Map();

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

function withSignIn(signIns: SignIns, server: string, next: SignIn | undefined): SignIns {
  const changed = new Map(signIns);

  if (next === undefined) changed.delete(server);
  else changed.set(server, next);

  return changed;
}

export function useIntegrationStatuses(active = true): IntegrationStatuses {
  const acts = useHostActs();
  const { workspaceId, held } = useIntegrationsRead(active);
  const answer = held?.rows;
  const [kept, setHeld] = useState({ workspaceId, signIns: NO_SIGN_INS });
  const marks = useRef(0);

  const told = useRef<{ answer: IntegrationStatusesAnswer; standing: ServerStanding } | undefined>(
    undefined,
  );

  if (kept.workspaceId !== workspaceId) {
    setHeld({ workspaceId, signIns: NO_SIGN_INS });
  }

  const signIns = kept.signIns;

  const setSignIns = useCallback(
    (change: (now: SignIns) => SignIns) =>
      setHeld((now) => ({ workspaceId: now.workspaceId, signIns: change(now.signIns) })),
    [],
  );

  const tell = useCallback(
    (latest: IntegrationStatusesAnswer, deadline: boolean) => {
      const before = told.current?.standing;

      const standing =
        told.current?.answer === latest && before !== undefined ? before : serverStandings(latest);

      told.current = { answer: latest, standing };
      marks.current += 1;

      const read = { mark: marks.current, at: Date.now() };
      const failures = deadline ? [] : (latest.signInFailures ?? []);
      setSignIns((now) =>
        signInsAfterRead(now, standing, failures, deadline ? undefined : before, read),
      );
    },
    [setSignIns],
  );

  useEffect(() => {
    if (answer !== undefined && told.current?.answer !== answer) tell(answer, false);
  }, [answer, tell]);

  const deadline = nextSignInDeadline(signIns);
  useEffect(() => {
    if (deadline === undefined) return;

    const wait = setTimeout(
      () => {
        const latest = told.current?.answer;

        if (latest !== undefined) tell(latest, true);
      },
      Math.max(0, deadline - Date.now()),
    );

    return () => clearTimeout(wait);
  }, [deadline, tell]);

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
    signInBegun: (server) => {
      if (told.current?.standing.get(server) === INTEGRATION_STATUS.CONNECTED) return;
      marks.current += 1;
      const begun = signInBegun(marks.current, Date.now(), !signInByGitHub(server));
      setSignIns((now) => withSignIn(now, server, begun));
    },
    cancelSignIn: async (server) => {
      if (integrationConnectionOf(server) === undefined) return false;
      const waited = signIns.get(server);
      setSignIns((now) => withSignIn(now, server, undefined));

      const canceled = await signInCanceled(server, (ask) =>
        acts[ACT_KIND.INTEGRATIONS_CANCEL]({
          ...ask,
          ...(workspaceId === undefined ? undefined : { workspaceId }),
        }),
      );

      if (canceled === undefined) {
        if (waited !== undefined) {
          setSignIns((now) => (now.has(server) ? now : withSignIn(now, server, waited)));
        }

        return false;
      }

      if (canceled === INTEGRATION_STATUS.PENDING) {
        marks.current += 1;
        const begun = signInBegun(marks.current, Date.now(), true);
        setSignIns((now) => withSignIn(now, server, begun));
      }

      return true;
    },
  };
}
