export const AUTOMATIONS_ROUTE = "/automations";

export const START_PURPOSE = {
  AUTOMATION: "automation",
} as const;

export const CREATE_WITH_AGENT_ROUTE = {
  pathname: "/start-task",
  params: { purpose: START_PURPOSE.AUTOMATION },
} as const;

export function automationRoute(automationId: string): string {
  return `${AUTOMATIONS_ROUTE}/${encodeURIComponent(automationId)}`;
}

export function automationRunsRoute(automationId: string, workspaceId?: string): string {
  const runs = `${automationRoute(automationId)}/runs`;

  return workspaceId === undefined
    ? runs
    : `${runs}?workspaceId=${encodeURIComponent(workspaceId)}`;
}
