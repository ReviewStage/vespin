import { type NamedServer, namedServers } from "./agent-servers-model.js";
import {
  INTEGRATION_NAME,
  INTEGRATION_STATUS,
  type IntegrationStatus,
  integrationConnectionOf,
} from "./integration-wire.js";

export interface ManagerServer extends Pick<NamedServer, "connection" | "name" | "accountName"> {
  readonly status?: IntegrationStatus | undefined;
}

export interface ManagerServerChange {
  readonly connection: string;
  readonly on: boolean;
}

export function managerServersChanged(
  allowed: readonly string[],
  { connection, on }: ManagerServerChange,
): readonly string[] {
  const others = allowed.filter((each) => each !== connection);

  return on ? [...others, connection] : others;
}

export function allowedManagerServer(connection: string): ManagerServer {
  const provider = integrationConnectionOf(connection)?.provider;

  return { connection, name: provider === undefined ? connection : INTEGRATION_NAME[provider] };
}

export function ownerManagerServers({
  statusOf,
  accountsOf,
  custom,
  allowed,
}: Pick<Parameters<typeof namedServers>[0], "statusOf" | "accountsOf"> & {
  readonly custom: readonly string[];
  readonly allowed: readonly string[];
}): readonly ManagerServer[] {
  const connected = namedServers({
    statusOf,
    accountsOf,
    standing: (status) =>
      status === INTEGRATION_STATUS.CONNECTED || status === INTEGRATION_STATUS.EXPIRED,
  });

  const usable = [...connected, ...custom.map((name) => ({ connection: name, name }))];
  const gone = allowed.filter((name) => !usable.some(({ connection }) => connection === name));

  return [...usable, ...gone.map(allowedManagerServer)].map((server) => ({
    ...server,
    status: statusOf(server.connection),
  }));
}
