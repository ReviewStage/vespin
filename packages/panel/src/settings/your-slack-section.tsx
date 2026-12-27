import { type ConnectedSlack, connectedSlacks } from "@repo/features/slack-member-token-view";
import { SettingsSection } from "@repo/ui";
import { useQueries } from "@tanstack/react-query";
import { workspaceIntegrationsQuery } from "../live-reads.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SlackMemberTokenRow } from "./slack-member-token-row.js";

export function useConnectedSlacks(): readonly ConnectedSlack[] {
  const workspaces = useAppStateSlice(selectWorkspaces) ?? [];

  const reads = useQueries({
    queries: workspaces.map((workspace) => workspaceIntegrationsQuery(workspace.id)),
  });

  const integrations = new Map(
    workspaces.map((workspace, at) => [workspace.id, reads[at]?.data] as const),
  );

  return connectedSlacks(workspaces, (workspaceId) => integrations.get(workspaceId));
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
