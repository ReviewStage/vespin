import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { useMutation, useQueries } from "@tanstack/react-query";
import { useAccountPreferences } from "../account-choices.js";
import { actMutation } from "../act-mutations.js";
import { workspaceIntegrationsQuery } from "../live-reads.js";
import { rowWrite } from "./row-write.js";
import { SwitchRow } from "./switch-row.js";

function answeredAll(): undefined {
  return undefined;
}

function useSlackWorkspaceId(workspaces: readonly Workspace[]): string | undefined {
  const reads = useQueries({
    queries: workspaces.map((workspace) => workspaceIntegrationsQuery(workspace.id)),
  });

  const at = reads.findIndex((read) => read.data?.slack.team !== undefined);

  return at === -1 ? undefined : workspaces[at]?.id;
}

export function SlackNotificationsRow({
  workspaces,
}: {
  workspaces: readonly Workspace[];
}): React.JSX.Element | null {
  const workspaceId = useSlackWorkspaceId(workspaces);

  const mutation = useMutation(actMutation(ACT_KIND.WORKSPACE_SLACK_BOT_NOTIFICATIONS));

  const on = useAccountPreferences().data?.slackNotifications;

  if (workspaceId === undefined || on === undefined) return null;

  return (
    <SwitchRow
      label="Slack notifications"
      labelReplayUnmasked
      checked={on}
      write={rowWrite(mutation, {
        ask: (notifications: boolean) => ({ workspaceId, notifications }),
        refused: answeredAll,
        drawn: (asked) => asked.notifications,
      })}
    />
  );
}
