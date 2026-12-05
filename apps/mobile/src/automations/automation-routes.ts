export const AUTOMATIONS_ROUTE = "/automations";

export function automationRoute(automationId: string): string {
  return `${AUTOMATIONS_ROUTE}/${encodeURIComponent(automationId)}`;
}

export function automationRunsRoute(automationId: string, workspaceId?: string): string {
  const runs = `${automationRoute(automationId)}/runs`;

  return workspaceId === undefined
    ? runs
    : `${runs}?workspaceId=${encodeURIComponent(workspaceId)}`;
}
