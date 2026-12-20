import { SettingsSection } from "@repo/ui";
import { useQueries } from "@tanstack/react-query";
import { workspaceIntegrationsQuery } from "../live-reads.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SlackMemberTokenRow } from "./slack-member-token-row.js";

export function YourSlackSection(): React.JSX.Element | null {
  const workspaces = useAppStateSlice(selectWorkspaces) ?? [];

  const reads = useQueries({
    queries: workspaces.map((workspace) => workspaceIntegrationsQuery(workspace.id)),
  });

  const connected = workspaces.flatMap((workspace, at) => {
    const slack = reads[at]?.data?.slack;

    return slack?.configured === true && slack.team !== undefined
      ? [{ workspace, team: slack.team }]
      : [];
  });

  if (connected.length === 0) return null;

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
