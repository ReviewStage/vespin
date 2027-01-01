import { AUTOMATION_FOLLOW } from "@repo/features/automation-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { EVERY_WORKSPACE } from "../app-state.js";
import { liveReadQuery } from "./live-read-query.js";

function automationsFollow<Kind extends (typeof AUTOMATION_FOLLOW)[keyof typeof AUTOMATION_FOLLOW]>(
  kind: Kind,
  id: string,
) {
  return {
    kind: ACT_KIND.AUTOMATIONS_FOLLOW,
    retry: ACT_KIND.AUTOMATIONS_RETRY,
    key: { kind, id },
  } as const;
}

export function workspaceAutomationsQuery(
  workspaceId: string | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.AUTOMATIONS,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId],
          follow: automationsFollow(AUTOMATION_FOLLOW.WORKSPACE, workspaceId),
          ...(rests && { rests }),
        },
  );
}

export function automationRunsQuery(automationId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.AUTOMATION_RUNS,
    automationId === undefined
      ? undefined
      : { ids: [automationId], follow: automationsFollow(AUTOMATION_FOLLOW.RUNS, automationId) },
  );
}

export function automationWorkspaceRunsQuery(workspaceId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.AUTOMATION_WORKSPACE_RUNS,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId],
          follow: automationsFollow(AUTOMATION_FOLLOW.WORKSPACE_RUNS, workspaceId),
        },
  );
}

export function workspaceIntegrationsQuery(
  workspaceId: string | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.WORKSPACE_INTEGRATIONS,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId],
          follow: {
            kind: ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW,
            retry: ACT_KIND.WORKSPACE_INTEGRATIONS_RETRY,
            key: { workspaceId },
          },
          ...(rests && { rests }),
        },
  );
}

export function repositoryListQuery(
  workspaceId: string | undefined,
  { rests }: { readonly rests?: true } = {},
) {
  return liveReadQuery(
    LIVE_READ.REPOSITORY_LISTS,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId],
          follow: {
            kind: ACT_KIND.TASKS_REPOSITORIES_FOLLOW,
            retry: ACT_KIND.TASKS_REPOSITORIES_RETRY,
            key: workspaceId === EVERY_WORKSPACE ? {} : { workspaceId },
          },
          ...(rests && { rests }),
        },
  );
}

export function tokenRepositoriesQuery(workspaceId: string) {
  return liveReadQuery(LIVE_READ.TOKEN_REPOSITORIES, {
    ids: [workspaceId],
    follow: {
      kind: ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_FOLLOW,
      retry: ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_RETRY,
      key: { workspaceId },
    },
  });
}

export function githubTokenQuery(accountId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.GITHUB_TOKEN,
    accountId === undefined
      ? undefined
      : {
          ids: [accountId],
          follow: {
            kind: ACT_KIND.GITHUB_TOKEN_FOLLOW,
            retry: ACT_KIND.GITHUB_TOKEN_RETRY,
            key: undefined,
          },
        },
  );
}
