import type { NamedServer } from "./agent-servers-model.js";
import { INTEGRATION_NAME, integrationConnectionOf } from "./integration-wire.js";

export type ManagerServer = Pick<NamedServer, "connection" | "name">;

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

export function ownerManagerServers(
  usable: readonly ManagerServer[],
  allowed: readonly string[],
): readonly ManagerServer[] {
  const gone = allowed.filter((name) => !usable.some(({ connection }) => connection === name));

  return [...usable, ...gone.map(allowedManagerServer)];
}
