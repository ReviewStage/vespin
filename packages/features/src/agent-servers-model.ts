import { CONNECTION_HEALTH, type ConnectionHealth } from "./integration-health.js";
import type { IntegrationStatusesAnswer } from "./integration-live.js";
import { integrationFound } from "./integration-search.js";
import { SIGN_IN, type SignIn, signInLine } from "./integration-sign-in.js";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  type IntegrationAccount,
  type IntegrationProvider,
  type IntegrationStatus,
  integrationAccountNames,
  integrationConnectionOf,
} from "./integration-wire.js";
import { searchTokens } from "./search-tokens.js";
import { andList, MCP_SERVER_LABEL, readFailedWords, VERB } from "./words.js";

export const SERVER_ROW = {
  SWITCH: "switch",
  CONNECT: "connect",
  RECONNECT: "reconnect",
  SIGNING_IN: "signing-in",
  TRY_AGAIN: "try-again",
  QUIET: "quiet",
  RETRY: "retry",
} as const;

type ServerRowKind = (typeof SERVER_ROW)[keyof typeof SERVER_ROW];

export const SERVER_ACTION = {
  CONNECT: "Connect",
  RECONNECT: VERB.RECONNECT,
  RETRY: VERB.TRY_AGAIN,
} as const;

export const SERVERS_LABEL = MCP_SERVER_LABEL.many;

export interface ServerRow {
  readonly provider: IntegrationProvider;
  readonly connection: string;
  readonly account?: IntegrationAccount;
  readonly accounts: number;
  readonly name: string;
  readonly accountName?: string;
  readonly kind: ServerRowKind;
  readonly on: boolean;
  readonly problem?: string;
  readonly said?: string;
  readonly note?: string;
}

function kindOf(
  status: IntegrationStatus | undefined,
  health: ConnectionHealth,
  signIn: SignIn | undefined,
  readFailed: boolean,
): ServerRowKind {
  if (status === undefined) return readFailed ? SERVER_ROW.RETRY : SERVER_ROW.QUIET;

  if (status !== INTEGRATION_STATUS.CONNECTED && signIn !== undefined) {
    return signIn.kind === SIGN_IN.WAITING ? SERVER_ROW.SIGNING_IN : SERVER_ROW.TRY_AGAIN;
  }

  switch (status) {
    case INTEGRATION_STATUS.CONNECTED:
      return health.kind === CONNECTION_HEALTH.BROKEN && health.reconnect
        ? SERVER_ROW.RECONNECT
        : SERVER_ROW.SWITCH;
    case INTEGRATION_STATUS.PENDING:
    case INTEGRATION_STATUS.DISCONNECTED:
      return SERVER_ROW.CONNECT;
    case INTEGRATION_STATUS.EXPIRED:
      return SERVER_ROW.RECONNECT;
    case INTEGRATION_STATUS.UNAVAILABLE:
      return SERVER_ROW.QUIET;
  }
}

function saidOf(said: string | undefined): Pick<ServerRow, "said"> {
  return said === undefined ? {} : { said };
}

function wordsOf(
  provider: IntegrationProvider,
  status: IntegrationStatus | undefined,
  health: ConnectionHealth,
  signIn: SignIn | undefined,
): Pick<ServerRow, "problem" | "said" | "note"> | undefined {
  if (status === INTEGRATION_STATUS.CONNECTED) {
    if (health.kind === CONNECTION_HEALTH.BROKEN) {
      return { problem: health.problem, ...saidOf(health.said) };
    }

    return health.kind === CONNECTION_HEALTH.FAILED
      ? { problem: readFailedWords("the tools") }
      : undefined;
  }

  if (signIn === undefined) return undefined;
  const { text, problem, said } = signInLine(provider, signIn);

  return problem ? { problem: text, ...saidOf(said) } : { note: text };
}

function serverAccountName(
  connection: string,
  accounts: readonly IntegrationAccount[],
): string | undefined {
  const named = integrationAccountNames(accounts).get(connection);

  const labeled = accounts.some(
    (account) => account.connection === connection && (account.label ?? "").trim() !== "",
  );

  return named !== undefined && (accounts.length > 1 || labeled) ? named : undefined;
}

export function serverName(
  provider: IntegrationProvider,
  connection: string,
  accounts: readonly IntegrationAccount[],
): string {
  return namedServer(provider, connection, accounts).name;
}

export function serverRows(input: {
  statusOf: (server: string) => IntegrationStatus | undefined;
  healthOf: (server: string) => ConnectionHealth;
  signInOf: (server: string) => SignIn | undefined;
  accountsOf?: (provider: IntegrationProvider) => readonly IntegrationAccount[];
  readFailed: boolean;
  disabled: readonly string[];
}): readonly ServerRow[] {
  const offered = INTEGRATION_PROVIDER_LIST.filter(
    (provider) => input.statusOf(provider) !== INTEGRATION_STATUS.UNAVAILABLE,
  );

  return offered.flatMap((provider) => {
    const accounts = input.accountsOf?.(provider) ?? [];
    const servers = accounts.length > 0 ? accounts : [undefined];

    return servers.map((account): ServerRow => {
      const connection = account?.connection ?? provider;
      const status = input.statusOf(connection);
      const health = input.healthOf(connection);
      const signIn = input.signInOf(connection);

      return {
        ...namedServer(provider, connection, accounts),
        ...(account !== undefined ? { account } : undefined),
        accounts: accounts.length,
        kind: kindOf(status, health, signIn, input.readFailed),
        on: !input.disabled.includes(connection),
        ...wordsOf(provider, status, health, signIn),
      };
    });
  });
}

export const SERVER_SECTION = {
  CONNECTED: "Connected",
  NOT_CONNECTED: "Not connected",
} as const;

export type ServerSection = (typeof SERVER_SECTION)[keyof typeof SERVER_SECTION];

export interface ServerGroup {
  readonly heading: ServerSection | undefined;
  readonly rows: readonly ServerRow[];
}

function sectionOf(row: ServerRow): ServerSection | undefined {
  switch (row.kind) {
    case SERVER_ROW.SWITCH:
    case SERVER_ROW.RECONNECT:
      return SERVER_SECTION.CONNECTED;
    case SERVER_ROW.CONNECT:
    case SERVER_ROW.SIGNING_IN:
    case SERVER_ROW.TRY_AGAIN:
      return SERVER_SECTION.NOT_CONNECTED;
    case SERVER_ROW.QUIET:
    case SERVER_ROW.RETRY:
      return undefined;
  }
}

export function serverGroups(rows: readonly ServerRow[]): readonly ServerGroup[] {
  const order = [undefined, SERVER_SECTION.CONNECTED, SERVER_SECTION.NOT_CONNECTED] as const;

  return order.flatMap((heading) => {
    const grouped = rows.filter((row) => sectionOf(row) === heading);

    return grouped.length === 0 ? [] : [{ heading, rows: grouped }];
  });
}

export interface ProviderGroup {
  readonly heading: ServerSection | undefined;
  readonly providers: readonly (readonly ServerRow[])[];
}

function providerGroups(
  rows: readonly ServerRow[],
  workspaceConnected: ReadonlySet<IntegrationProvider>,
): readonly ProviderGroup[] {
  const byProvider = new Map<IntegrationProvider, ServerRow[]>();

  for (const row of rows) {
    const own = byProvider.get(row.provider);

    if (own === undefined) byProvider.set(row.provider, [row]);
    else own.push(row);
  }

  const headingOf = (own: readonly ServerRow[]) =>
    own.some(
      (row) => workspaceConnected.has(row.provider) || sectionOf(row) === SERVER_SECTION.CONNECTED,
    )
      ? SERVER_SECTION.CONNECTED
      : own[0] === undefined
        ? undefined
        : sectionOf(own[0]);

  const order = [undefined, SERVER_SECTION.CONNECTED, SERVER_SECTION.NOT_CONNECTED] as const;
  const providers = [...byProvider.values()];

  return order.flatMap((heading) => {
    const grouped = providers.filter((own) => headingOf(own) === heading);

    return grouped.length === 0 ? [] : [{ heading, providers: grouped }];
  });
}

export function serversOnWords(rows: readonly ServerRow[]): string {
  return `${rows.filter((row) => row.on).length} of ${rows.length} on`;
}

const SERVERS_NAMED_MOST = 3;

export interface ServersChoiceWords {
  readonly face: string;
  readonly note: string | undefined;
}

export function serversChoiceWords(names: {
  readonly on: readonly string[];
  readonly off: readonly string[];
}): ServersChoiceWords {
  const { on, off } = names;

  if (on.length === 0 && off.length === 0) return { face: "None", note: "None connected yet." };

  if (off.length === 0) return { face: "All", note: undefined };

  if (on.length === 0) return { face: "None", note: undefined };
  const face = `${on.length} of ${on.length + off.length}`;

  if (off.length <= on.length) {
    return { face, note: off.length <= SERVERS_NAMED_MOST ? `${andList(off)} off.` : undefined };
  }

  return { face, note: on.length <= SERVERS_NAMED_MOST ? `Only ${andList(on)} on.` : undefined };
}

export function switchedOffWords(off: readonly string[]): string {
  if (off.length === 0) return "All";

  return `All but ${off.length <= SERVERS_NAMED_MOST ? andList(off) : off.length}`;
}

export function searchServers(rows: readonly ServerRow[], query: string): readonly ServerRow[] {
  const tokens = searchTokens(query);

  return rows.filter(
    (row) =>
      integrationFound(row.provider, tokens) ||
      (row.account !== undefined &&
        tokens.every((token) => row.name.toLowerCase().includes(token))),
  );
}

const NONE_CONNECTED: ReadonlySet<IntegrationProvider> = new Set();

export function foundProviderGroups(
  rows: readonly ServerRow[],
  query: string,
  workspaceConnected: ReadonlySet<IntegrationProvider> = NONE_CONNECTED,
): readonly ProviderGroup[] {
  const found = new Set(searchServers(rows, query).map((row) => row.provider));

  return providerGroups(
    rows
      .filter((row) => found.has(row.provider))
      .toSorted((one, other) =>
        INTEGRATION_NAME[one.provider].localeCompare(INTEGRATION_NAME[other.provider], "en"),
      ),
    workspaceConnected,
  );
}

export interface NamedServer {
  readonly provider: IntegrationProvider;
  readonly connection: string;
  readonly name: string;
  readonly accountName?: string;
}

function namedServer(
  provider: IntegrationProvider,
  connection: string,
  accounts: readonly IntegrationAccount[],
): NamedServer {
  const accountName = serverAccountName(connection, accounts);
  const name = INTEGRATION_NAME[provider];

  return accountName === undefined
    ? { provider, connection, name }
    : { provider, connection, name: `${name} · ${accountName}`, accountName };
}

export function namedServers(input: {
  statusOf: (server: string) => IntegrationStatus | undefined;
  accountsOf: (provider: IntegrationProvider) => readonly IntegrationAccount[];
  standing: (status: IntegrationStatus | undefined) => boolean;
}): readonly NamedServer[] {
  return INTEGRATION_PROVIDER_LIST.flatMap((provider) => {
    const accounts = input.accountsOf(provider);

    const servers: readonly NamedServer[] =
      accounts.length === 0
        ? [{ provider, connection: provider, name: INTEGRATION_NAME[provider] }]
        : accounts.map((account) => namedServer(provider, account.connection, accounts));

    return servers.filter((server) => input.standing(input.statusOf(server.connection)));
  });
}

export function serverStandings(
  answer: IntegrationStatusesAnswer,
): ReadonlyMap<string, IntegrationStatus> {
  return new Map([
    ...INTEGRATION_PROVIDER_LIST.map(
      (provider) => [provider, answer.integrations[provider]] as const,
    ),
    ...(answer.accounts ?? []).map((account) => [account.connection, account.status] as const),
  ]);
}

export interface HandedServer extends NamedServer {
  readonly on: boolean;
}

export function handedServers(
  answer: IntegrationStatusesAnswer,
  disabled: readonly string[],
): readonly HandedServer[] {
  const standing = serverStandings(answer);
  const accounts = answer.accounts ?? [];

  return namedServers({
    statusOf: (server) => standing.get(server),
    accountsOf: (provider) =>
      accounts
        .filter((account) => account.provider === provider)
        .toSorted(
          (a, b) =>
            (integrationConnectionOf(a.connection)?.place ?? 0) -
            (integrationConnectionOf(b.connection)?.place ?? 0),
        ),
    standing: (status) => status === INTEGRATION_STATUS.CONNECTED,
  }).map((server) => ({ ...server, on: !disabled.includes(server.connection) }));
}

export function switchedServers(
  disabled: readonly string[],
  connection: string,
  on: boolean,
): readonly string[] {
  const others = disabled.filter((each) => each !== connection);

  return on ? others : [...others, connection];
}

export const SERVER_HANDED = {
  OPENS: "opens",
  STEERS: "steers",
} as const;

export type ServerHanded = (typeof SERVER_HANDED)[keyof typeof SERVER_HANDED];

const SERVER_MENTION_NOTE = {
  OFF_OPENS: "This message hands it to the turn it opens alone; the switch stays off.",
  OFF_STEERS:
    "Sent into a turn under way, this message hands it to the next turn alone; the switch stays off.",
  NOT_CONNECTED: "Not connected, so no agent is handed it.",
  EXPIRED: "Sign-in expired. A call to it asks you to reconnect it first.",
} as const;

export function serverMentionNote(
  row: ServerRow,
  agent: { readonly handed: ServerHanded | undefined } | undefined,
): string | undefined {
  switch (row.kind) {
    case SERVER_ROW.CONNECT:
    case SERVER_ROW.TRY_AGAIN:
      return SERVER_MENTION_NOTE.NOT_CONNECTED;
    case SERVER_ROW.RECONNECT:
      return row.problem === undefined ? SERVER_MENTION_NOTE.EXPIRED : undefined;
    case SERVER_ROW.SIGNING_IN:
    case SERVER_ROW.QUIET:
    case SERVER_ROW.RETRY:
      return undefined;
    case SERVER_ROW.SWITCH:
      if (agent?.handed === undefined || row.on) return undefined;

      return agent.handed === SERVER_HANDED.STEERS
        ? SERVER_MENTION_NOTE.OFF_STEERS
        : SERVER_MENTION_NOTE.OFF_OPENS;
  }
}
