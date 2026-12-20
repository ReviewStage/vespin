import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { serverStandings } from "@repo/features/agent-servers-model";
import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import {
  signInBegun as begunSignIn,
  nextSignInDeadline,
  type SignIn,
  type SignIns,
  serverAccounts,
  serverStatus,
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
import type { AppStateSnapshot } from "@repo/host/app-state";
import { effectServices, useWait } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createStore, type Store, useSelector } from "@tanstack/react-store";
import { Clock, Context, Duration, Effect } from "effect";
import { useCallback, useEffect, useMemo, useState } from "react";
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

type Standing = ReadonlyMap<string, IntegrationStatus>;

const NO_ACCOUNTS: readonly IntegrationAccount[] = [];

const NO_PROVIDERS: readonly IntegrationProvider[] = [];

function standingOfRead(answer: IntegrationStatusesAnswer): Standing {
  return serverStandings(answer);
}

const NO_SIGN_INS: SignIns = new Map();

function untilDeadline(deadline: number, passed: () => void): Effect.Effect<void> {
  return Effect.flatMap(Clock.currentTimeMillis, (now) =>
    Effect.andThen(Effect.sleep(Duration.millis(Math.max(0, deadline - now))), Effect.sync(passed)),
  );
}

interface Book {
  readonly signIns: SignIns;
}

const NO_BOOK: Book = { signIns: NO_SIGN_INS };

interface Ledger {
  marks: number;
  told: { readonly answer: IntegrationStatusesAnswer; readonly standing: Standing } | undefined;
}

interface Shared {
  readonly owner: string | null;
  readonly workspaceId: string | undefined;
  readonly book: Store<Book>;
  readonly ledger: Ledger;
}

function freshShared(owner: string | null, workspaceId: string | undefined): Shared {
  return {
    owner,
    workspaceId,
    book: createStore(NO_BOOK),
    ledger: { marks: 0, told: undefined },
  };
}

let shared = freshShared(null, undefined);

function sharedOf(owner: string | null, workspaceId: string | undefined): Shared {
  if (shared.owner !== owner || shared.workspaceId !== workspaceId) {
    shared = freshShared(owner, workspaceId);
  }

  return shared;
}

function clockNow(): number {
  return Context.get(effectServices.state, Clock.Clock).currentTimeMillisUnsafe();
}

const selectOwner = ({ account }: AppStateSnapshot): string | null =>
  account.status === ACCOUNT_STATUS.SIGNED_IN ? (account.id ?? null) : null;

function withSignIns(book: Book, change: (signIns: SignIns) => SignIns): Book {
  return { ...book, signIns: change(book.signIns) };
}

export function useIntegrationStatuses(): IntegrationStatuses {
  const { mutateAsync: cancelIntegration } = useMutation(actMutation(ACT_KIND.INTEGRATIONS_CANCEL));
  const owner = useAppStateSlice(selectOwner) ?? null;
  const currentWorkspace = useCurrentWorkspaceId();
  const workspaceId = owner === null ? undefined : currentWorkspace;
  const held = useQuery(integrationsQuery(workspaceId));
  const { mutateAsync: retryIntegrations } = useMutation(integrationsRetryMutation());
  const answer = held.data;
  const { book, ledger } = sharedOf(owner, workspaceId);
  const { signIns } = useSelector(book);
  const wait = useWait();
  const [passed, setPassed] = useState(0);
  const change = useCallback((next: (held: Book) => Book) => book.setState(next), [book]);

  const tell = useCallback(
    (latest: IntegrationStatusesAnswer, deadline: boolean) => {
      const before = ledger.told?.standing;
      const standing = ledger.told?.answer === latest ? before : standingOfRead(latest);

      if (standing === undefined) return;
      ledger.told = { answer: latest, standing };
      ledger.marks += 1;
      const read = { mark: ledger.marks, at: clockNow() };
      const failures = deadline ? [] : (latest.signInFailures ?? []);
      change((book) => ({
        signIns: signInsAfterRead(
          book.signIns,
          standing,
          failures,
          deadline ? undefined : before,
          read,
        ),
      }));
    },
    [ledger, change],
  );

  useEffect(() => {
    if (answer !== undefined && ledger.told?.answer !== answer) tell(answer, false);
  }, [answer, ledger, tell]);

  useEffect(() => {
    if (passed === 0) return;
    const latest = ledger.told?.answer;

    if (latest !== undefined) tell(latest, true);
  }, [passed, ledger, tell]);

  const deadline = nextSignInDeadline(signIns);
  useEffect(() => {
    if (deadline !== undefined) wait.start(untilDeadline(deadline, () => setPassed((n) => n + 1)));
  }, [deadline, wait]);

  const standing = useMemo(
    () => (answer === undefined ? undefined : standingOfRead(answer)),
    [answer],
  );

  const signInBegun = useCallback(
    (server: string) => {
      if (ledger.told?.standing.get(server) === INTEGRATION_STATUS.CONNECTED) return;
      ledger.marks += 1;
      const signIn = begunSignIn(ledger.marks, clockNow(), !signInByGitHub(server));
      change((book) => withSignIns(book, (held) => new Map(held).set(server, signIn)));
    },
    [ledger, change],
  );

  const cancelSignIn = useCallback(
    async (server: string): Promise<boolean> => {
      if (integrationConnectionOf(server) === undefined) return false;
      const waited = book.state.signIns.get(server);
      change((book) =>
        withSignIns(book, (held) => {
          const rest = new Map(held);
          rest.delete(server);

          return rest;
        }),
      );

      const canceled = await signInCanceled(server, (params) =>
        cancelIntegration({
          ...params,
          ...(workspaceId === undefined ? undefined : { workspaceId }),
        }),
      );

      if (canceled === undefined) {
        if (waited !== undefined) {
          change((book) =>
            withSignIns(book, (held) =>
              held.has(server) ? held : new Map(held).set(server, waited),
            ),
          );
        }

        return false;
      }

      if (canceled === INTEGRATION_STATUS.PENDING) {
        ledger.marks += 1;
        const begun = begunSignIn(ledger.marks, clockNow(), true);
        change((book) => withSignIns(book, (held) => new Map(held).set(server, begun)));
      }

      return true;
    },
    [cancelIntegration, book, change, ledger, workspaceId],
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
      signInBegun,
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
    signInBegun,
    cancelSignIn,
  ]);
}
