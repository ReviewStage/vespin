import type { WorkspaceSlack } from "@repo/features/workspace-integrations-live";
import type { Workspace } from "@repo/features/workspace-wire";
import { SettingsSection } from "@repo/ui";
import { useQueries } from "@tanstack/react-query";
import { workspaceIntegrationsQuery } from "../live-reads.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SlackMemberTokenRow } from "./slack-member-token-row.js";

export interface ConnectedSlack {
  readonly workspace: Workspace;
  readonly team: NonNullable<WorkspaceSlack["team"]>;
}

export function useConnectedSlacks(): readonly ConnectedSlack[] {
  const workspaces = useAppStateSlice(selectWorkspaces) ?? [];

  const reads = useQueries({
    queries: workspaces.map((workspace) => workspaceIntegrationsQuery(workspace.id)),
  });

  return workspaces.flatMap((workspace, at) => {
    const slack = reads[at]?.data?.slack;

    return slack?.configured === true && slack.team !== undefined
      ? [{ workspace, team: slack.team }]
      : [];
  });
}

export function YourSlackSection({
  connected,
}: {
  connected: readonly ConnectedSlack[];
}): React.JSX.Element {
  return (
    <SettingsSection {...settingsSectionHead(SECTION.YOUR_SLACK)}>
      {connected.map(({ workspace, team }) => (
        <SlackMemberTokenRow
          key={workspace.id}
          workspaceId={workspace.id}
          label={team.name}
          place={workspace.name}
        />
      ))}
    </SettingsSection>
  );
}
