import {
  SLACK_MANAGER_APP_ROW_STATE,
  type SlackManagerAppListAnswer,
} from "@repo/features/slack-manager-app-wire";
import { ACT_KIND } from "@repo/host/acts";
import { askAct } from "../act.js";

export type ListAnswer = SlackManagerAppListAnswer | { readonly failure: string };

export function listQueryKey(workspaceId: string) {
  return [ACT_KIND.SLACK_MANAGER_APP_LIST, workspaceId] as const;
}

export function readManagerApps(workspaceId: string): Promise<ListAnswer> {
  return askAct(ACT_KIND.SLACK_MANAGER_APP_LIST, { workspaceId });
}

export function managersWithOwnApp(workspaceId: string) {
  return {
    queryKey: listQueryKey(workspaceId),
    queryFn: () => readManagerApps(workspaceId),
    select: (answer: ListAnswer): ReadonlySet<string> | undefined =>
      "failure" in answer
        ? undefined
        : new Set(
            answer.managers
              .filter((manager) => manager.state === SLACK_MANAGER_APP_ROW_STATE.INSTALLED)
              .map((manager) => manager.agentId),
          ),
  };
}
