import {
  providerGroups,
  SERVER_SECTION,
  type ServerRow,
  searchServers,
} from "@repo/features/agent-servers-model";
import { activeGitHubAccounts } from "@repo/features/github-held-elsewhere";
import {
  INTEGRATION_NAME,
  INTEGRATION_PROVIDER,
  type IntegrationProvider,
} from "@repo/features/integration-wire";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import type { WorkspaceIntegrations } from "@repo/features/workspace-integrations-live";
import {
  workspaceServiceAccounts,
  workspaceServiceFromWire,
} from "@repo/features/workspace-services";
import type { Workspace } from "@repo/features/workspace-wire";
import { SETTINGS_SCOPE_HEADING } from "./settings-views.js";

interface WorkspaceConnections {
  readonly workspace: Pick<Workspace, "github" | "githubInstallations"> | undefined;
  readonly integrations: WorkspaceIntegrations | undefined;
}

interface ListedApp {
  readonly rows: readonly ServerRow[];
  readonly workspaceNames: readonly string[] | undefined;
}

const { YOU, WORKSPACE } = SETTINGS_SCOPE_HEADING;

const LISTED_HEADINGS = [undefined, YOU, WORKSPACE, SERVER_SECTION.NOT_CONNECTED] as const;

interface IntegrationGroup {
  readonly heading: (typeof LISTED_HEADINGS)[number];
  readonly apps: readonly ListedApp[];
}

function workspaceAccountNames(
  provider: IntegrationProvider,
  { workspace, integrations }: WorkspaceConnections,
): readonly string[] | undefined {
  if (provider === INTEGRATION_PROVIDER.GITHUB) {
    const accounts = workspace === undefined ? [] : activeGitHubAccounts(workspace);

    return accounts.length === 0 ? undefined : accounts.map(({ login }) => login);
  }

  const service = workspaceServiceFromWire(provider);

  const accounts =
    service === undefined || integrations === undefined
      ? []
      : workspaceServiceAccounts(service, integrations);

  return accounts.length === 0 ? undefined : accounts.flatMap(({ name }) => name ?? []);
}

export function integrationGroups(
  rows: readonly ServerRow[],
  query: string,
  connections: WorkspaceConnections,
): readonly IntegrationGroup[] {
  const tokens = searchTokens(query);
  const searched = new Set(searchServers(rows, query).map((row) => row.provider));

  const matching = rows.filter(
    ({ provider }) =>
      searched.has(provider) ||
      matchesTokens(
        [INTEGRATION_NAME[provider], ...(workspaceAccountNames(provider, connections) ?? [])],
        tokens,
      ),
  );

  const listed = providerGroups(matching).flatMap(({ heading, providers }) =>
    providers.map((own) => {
      if (heading === SERVER_SECTION.CONNECTED) {
        return { heading: YOU, rows: own, workspaceNames: undefined };
      }

      const workspaceNames = own[0] && workspaceAccountNames(own[0].provider, connections);

      return {
        heading: workspaceNames === undefined ? heading : WORKSPACE,
        rows: own,
        workspaceNames,
      };
    }),
  );

  return LISTED_HEADINGS.flatMap((heading) => {
    const apps = listed.filter((app) => app.heading === heading);

    return apps.length === 0 ? [] : [{ heading, apps }];
  });
}
