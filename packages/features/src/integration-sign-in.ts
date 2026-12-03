import { Duration } from "effect";
import { saidWords } from "./integration-health.js";
import type { IntegrationStatusView } from "./integration-view.js";
import {
  INTEGRATION_GRANT,
  INTEGRATION_GRANT_OF,
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_SIGN_IN_FAILURE,
  INTEGRATION_STATUS,
  type IntegrationAccount,
  type IntegrationProvider,
  type IntegrationSignInFailure,
  type IntegrationStatus,
  integrationConnectionOf,
} from "./integration-wire.js";
import { VERB } from "./words.js";

export const SIGN_IN = {
  WAITING: "waiting",
  FAILED: "failed",
  UNFINISHED: "unfinished",
} as const;

type SignInFailure = Omit<IntegrationSignInFailure, "provider">;

export type SignIn =
  | {
      readonly kind: typeof SIGN_IN.WAITING;
      readonly since: number;
      readonly deadline: number;
      readonly seenPending: boolean;
    }
  | {
      readonly kind: typeof SIGN_IN.FAILED;
      readonly since: number;
      readonly failure?: SignInFailure;
    }
  | {
      readonly kind: typeof SIGN_IN.UNFINISHED;
      readonly since: number;
    };

const SIGN_IN_WAIT = Duration.minutes(3);

export const SIGN_IN_ACTION = {
  CANCEL: "Cancel",
  REOPEN: "Reopen",
  TRY_AGAIN: VERB.TRY_AGAIN,
} as const;

interface SignInRead {
  readonly status: IntegrationStatus | undefined;
  readonly failure?: SignInFailure | undefined;
  readonly mark: number;
  readonly at: number;
}

export function signInBegun(mark: number, at: number, seenPending: boolean): SignIn {
  return {
    kind: SIGN_IN.WAITING,
    since: mark,
    deadline: at + Duration.toMillis(SIGN_IN_WAIT),
    seenPending,
  };
}

function signInAfterRead(signIn: SignIn | undefined, read: SignInRead): SignIn | undefined {
  if (read.status === INTEGRATION_STATUS.CONNECTED) return undefined;

  if (signIn !== undefined && read.mark <= signIn.since) return signIn;

  if (read.failure !== undefined) {
    return { kind: SIGN_IN.FAILED, since: signIn?.since ?? read.mark, failure: read.failure };
  }

  if (signIn === undefined) {
    return read.status === INTEGRATION_STATUS.PENDING
      ? signInBegun(read.mark, read.at, true)
      : undefined;
  }

  if (signIn.kind !== SIGN_IN.WAITING) return signIn;

  if (signIn.seenPending && read.status !== INTEGRATION_STATUS.PENDING) {
    return { kind: SIGN_IN.FAILED, since: signIn.since };
  }

  return read.at >= signIn.deadline ? { kind: SIGN_IN.UNFINISHED, since: signIn.since } : signIn;
}

export type SignIns = ReadonlyMap<string, SignIn>;

export type ServerStanding = ReadonlyMap<string, IntegrationStatus>;

export function serverStatus(
  standing: ServerStanding | undefined,
  signIns: SignIns,
  server: string,
): IntegrationStatus | undefined {
  const read = standing?.get(server);

  if (read !== undefined) return read;
  const signIn = signIns.get(server);

  if (signIn === undefined) return undefined;

  return signIn.kind === SIGN_IN.WAITING
    ? INTEGRATION_STATUS.PENDING
    : INTEGRATION_STATUS.DISCONNECTED;
}

export function serverAccounts(
  provider: IntegrationProvider,
  accounts: readonly IntegrationAccount[],
  signIns: SignIns,
  statusOf: (server: string) => IntegrationStatus | undefined,
): readonly IntegrationAccount[] {
  const unlisted = [...signIns.keys()].flatMap((server): IntegrationAccount[] => {
    const added = integrationConnectionOf(server);

    if (added === undefined) return [];

    if (accounts.some((account) => account.connection === server)) return [];

    if (added.place === 1 && !accounts.some((account) => account.provider === added.provider)) {
      return [];
    }

    return [
      {
        provider: added.provider,
        connection: server,
        status: statusOf(server) ?? INTEGRATION_STATUS.PENDING,
      },
    ];
  });

  return [...accounts, ...unlisted]
    .filter((account) => account.provider === provider)
    .toSorted(
      (a, b) =>
        (integrationConnectionOf(a.connection)?.place ?? 0) -
        (integrationConnectionOf(b.connection)?.place ?? 0),
    );
}

export function signInsAfterRead(
  signIns: SignIns,
  standing: ServerStanding,
  failures: readonly IntegrationSignInFailure[],
  before: ServerStanding | undefined,
  read: { readonly mark: number; readonly at: number },
): SignIns {
  const next = new Map<string, SignIn>();
  const servers = new Set([...INTEGRATION_PROVIDER_LIST, ...standing.keys(), ...signIns.keys()]);

  for (const server of servers) {
    const status = standing.get(server);
    const held = signIns.get(server);
    const named = failures.find((failure) => (failure.connection ?? failure.provider) === server);

    const failure =
      named === undefined
        ? undefined
        : {
            reason: named.reason,
            ...(named.message !== undefined ? { message: named.message } : undefined),
          };

    const signIn =
      failure === undefined && before !== undefined && before.get(server) === status
        ? held
        : signInAfterRead(held, { status, failure, ...read });

    if (signIn !== undefined) next.set(server, signIn);
  }

  return next;
}

export function signInByGitHub(server: string): boolean {
  const provider = integrationConnectionOf(server)?.provider;

  return (
    provider !== undefined && INTEGRATION_GRANT_OF[provider] === INTEGRATION_GRANT.GITHUB_SIGN_IN
  );
}

export interface SignInCancelAsk {
  readonly provider: IntegrationProvider;
  readonly connection?: string;
}

export async function signInCanceled(
  server: string,
  cancel: (ask: SignInCancelAsk) => Promise<IntegrationStatusView>,
): Promise<IntegrationStatus | undefined> {
  const provider = integrationConnectionOf(server)?.provider;

  if (provider === undefined) return undefined;

  if (signInByGitHub(server)) return INTEGRATION_STATUS.DISCONNECTED;

  const answer = await cancel({
    provider,
    ...(server === provider ? undefined : { connection: server }),
  }).catch(() => undefined);

  return answer === undefined || "failure" in answer ? undefined : answer.status;
}

export function nextSignInDeadline(signIns: SignIns): number | undefined {
  const deadlines = [...signIns.values()].flatMap((signIn) =>
    signIn.kind === SIGN_IN.WAITING ? [signIn.deadline] : [],
  );

  return deadlines.length === 0 ? undefined : Math.min(...deadlines);
}

export interface SignInLine {
  readonly text: string;
  readonly problem: boolean;
  readonly said?: string;
}

function failedLine(name: string, failure: SignInFailure | undefined): SignInLine {
  if (failure?.reason === INTEGRATION_SIGN_IN_FAILURE.CANCELED) {
    return { text: `You canceled connecting ${name}.`, problem: false };
  }

  if (failure?.message !== undefined) {
    return {
      text: `${name} could not be connected.`,
      problem: true,
      said: saidWords(`${name}'s sign-in`, failure.message),
    };
  }

  const why =
    failure === undefined ? "the sign-in came back without access" : "the sign-in was refused";

  return { text: `${name} could not be connected: ${why}.`, problem: true };
}

export function signInLine(provider: IntegrationProvider, signIn: SignIn): SignInLine {
  const name = INTEGRATION_NAME[provider];

  switch (signIn.kind) {
    case SIGN_IN.WAITING:
      return { text: `Waiting for ${name} in your browser…`, problem: false };
    case SIGN_IN.FAILED:
      return failedLine(name, signIn.failure);
    case SIGN_IN.UNFINISHED:
      return { text: "Sign-in didn't finish.", problem: false };
  }
}
