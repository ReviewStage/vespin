import { serverStandings } from "./agent-servers-model.js";
import type { IntegrationStatusesAnswer } from "./integration-live.js";
import {
  type ServerStanding,
  type SignIn,
  type SignInCancelAsk,
  type SignIns,
  signInBegun,
  signInByGitHub,
  signInCanceled,
  signInsAfterRead,
} from "./integration-sign-in.js";
import type { IntegrationStatusView } from "./integration-view.js";
import { INTEGRATION_STATUS, integrationConnectionOf } from "./integration-wire.js";

export interface SignInLedger {
  readonly signIns: () => SignIns;
  readonly subscribe: (listener: () => void) => () => void;
  readonly read: (answer: IntegrationStatusesAnswer) => void;
  readonly deadlinePassed: () => void;
  readonly begin: (server: string) => void;
  readonly cancel: (
    server: string,
    cancel: (ask: SignInCancelAsk) => Promise<IntegrationStatusView>,
  ) => Promise<boolean>;
}

function signInLedger(now: () => number): SignInLedger {
  let signIns: SignIns = new Map();
  let marks = 0;

  let told:
    | { readonly answer: IntegrationStatusesAnswer; readonly standing: ServerStanding }
    | undefined;

  const listeners = new Set<() => void>();

  const set = (next: SignIns) => {
    signIns = next;

    for (const listener of listeners) listener();
  };

  const put = (server: string, signIn: SignIn) => set(new Map(signIns).set(server, signIn));

  const nextRead = () => {
    marks += 1;

    return { mark: marks, at: now() };
  };

  const wait = (server: string, seenPending: boolean) => {
    const { mark, at } = nextRead();
    put(server, signInBegun(mark, at, seenPending));
  };

  return {
    signIns: () => signIns,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    read: (answer) => {
      if (told?.answer === answer) return;
      const before = told?.standing;
      const standing = serverStandings(answer);
      told = { answer, standing };
      set(signInsAfterRead(signIns, standing, answer.signInFailures ?? [], before, nextRead()));
    },
    deadlinePassed: () => {
      if (told === undefined) return;
      set(signInsAfterRead(signIns, told.standing, [], undefined, nextRead()));
    },
    begin: (server) => {
      if (told?.standing.get(server) === INTEGRATION_STATUS.CONNECTED) return;
      wait(server, !signInByGitHub(server));
    },
    cancel: async (server, cancel) => {
      if (integrationConnectionOf(server) === undefined) return false;
      const waited = signIns.get(server);
      const rest = new Map(signIns);
      rest.delete(server);
      set(rest);

      const canceled = await signInCanceled(server, cancel);

      if (canceled === undefined) {
        if (waited !== undefined && !signIns.has(server)) put(server, waited);

        return false;
      }

      if (canceled === INTEGRATION_STATUS.PENDING) wait(server, true);

      return true;
    },
  };
}

export function signInLedgers(
  now: () => number,
): (accountId: string | undefined, workspaceId: string | undefined) => SignInLedger {
  let held:
    | {
        readonly accountId: string | undefined;
        readonly workspaceId: string | undefined;
        readonly ledger: SignInLedger;
      }
    | undefined;

  return (accountId, workspaceId) => {
    if (held === undefined || held.accountId !== accountId || held.workspaceId !== workspaceId) {
      held = { accountId, workspaceId, ledger: signInLedger(now) };
    }

    return held.ledger;
  };
}
