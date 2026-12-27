import { serverName } from "@repo/features/agent-servers-model";
import { INTEGRATION_PROVIDER, integrationConnectionOf } from "@repo/features/integration-wire";
import type { ToolCallView } from "@repo/features/tool-call-model";
import { CALL_KIND } from "@repo/features/turn-rows";
import { createContext, type ReactNode, useCallback, useContext } from "react";
import { useIntegrationStatuses } from "../integration-statuses.js";

type ConnectionNameOf = (connection: string) => string | undefined;

const ConnectionNamesContext = createContext<ConnectionNameOf | undefined>(undefined);

function ConnectionNamesReading({ children }: { children: ReactNode }): ReactNode {
  const statuses = useIntegrationStatuses();
  const { accountsOf } = statuses;

  const nameOf = useCallback<ConnectionNameOf>(
    (connection) => {
      const held = integrationConnectionOf(connection);

      if (held === undefined) return undefined;
      const { provider, place } = held;

      if (provider === INTEGRATION_PROVIDER.LINEAR && place === 1) return undefined;
      const accounts = accountsOf(provider);

      return accounts.some((account) => account.connection === connection)
        ? serverName(provider, connection, accounts)
        : undefined;
    },
    [accountsOf],
  );

  return <ConnectionNamesContext value={nameOf}>{children}</ConnectionNamesContext>;
}

export function ConnectionNames({
  needed,
  children,
}: {
  needed: boolean;
  children: ReactNode;
}): ReactNode {
  return needed ? <ConnectionNamesReading>{children}</ConnectionNamesReading> : children;
}

export function useNamedServer(view: ToolCallView): ToolCallView {
  const nameOf = useContext(ConnectionNamesContext);

  if (view.kind !== CALL_KIND.MCP_TOOL && view.kind !== CALL_KIND.SEARCH_TOOLS) return view;
  const { account, connection } = view;
  const name = connection === undefined ? undefined : nameOf?.(connection);

  return account !== undefined || name === undefined ? view : { ...view, server: name };
}
