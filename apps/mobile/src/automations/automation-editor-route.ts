import type { AutomationPresetName } from "@repo/features/automation-presets";

const AUTOMATION_EDITOR_ROUTE = {
  EDITOR: "/automation-editor",
  TIME_ZONE: "/automation-editor/time-zone",
  PROMPT: "/automation-editor/prompt",
  AGENT: "/automation-editor/agent",
} as const;

export function newAutomationRoute(preset?: AutomationPresetName) {
  return {
    pathname: AUTOMATION_EDITOR_ROUTE.EDITOR,
    params: preset === undefined ? {} : { preset },
  } as const;
}

export function proposedAutomationRoute(proposal: string) {
  return { pathname: AUTOMATION_EDITOR_ROUTE.EDITOR, params: { proposal } } as const;
}

export function editAutomationRoute(automationId: string, workspaceId: string) {
  return {
    pathname: AUTOMATION_EDITOR_ROUTE.EDITOR,
    params: { automation: automationId, workspace: workspaceId },
  } as const;
}

export interface EditorParams {
  readonly automation?: string | undefined;
  readonly proposal?: string | undefined;
  readonly preset?: string | undefined;
  readonly workspace?: string | undefined;
}

export interface EditorPicked {
  readonly zone?: string | undefined;
  readonly agent?: string | undefined;
}

export const FIRST_RUN_AGENT = "first-run";

function presentParams(params: EditorParams & EditorPicked): Record<string, string> {
  return Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

export function pickedRoute(editor: EditorParams, picked: EditorPicked) {
  return {
    pathname: AUTOMATION_EDITOR_ROUTE.EDITOR,
    params: presentParams({ ...editor, ...picked }),
  } as const;
}

export function timeZoneRoute(zone: string, editor: EditorParams) {
  return {
    pathname: AUTOMATION_EDITOR_ROUTE.TIME_ZONE,
    params: presentParams({ ...editor, zone }),
  } as const;
}

export const PROMPT_ROUTE = AUTOMATION_EDITOR_ROUTE.PROMPT;

export function runsAgentRoute(agentId: string | null, workspaceId: string, editor: EditorParams) {
  return {
    pathname: AUTOMATION_EDITOR_ROUTE.AGENT,
    params: presentParams({ ...editor, agent: agentId ?? FIRST_RUN_AGENT, workspace: workspaceId }),
  } as const;
}
