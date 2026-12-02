const KEPT_KIND = {
  PLAN: "plan",
  AGENT: "agent",
  TASK_SECTIONS: "taskSections",
  REPOSITORY_PIN: "repositoryPin",
  WORKSPACE: "workspace",
  WORKSPACE_PEOPLE: "workspacePeople",
  WORKSPACE_INVITATION: "workspaceInvitation",
  AUTOMATION: "automation",
  INBOX_ITEM: "inboxItem",
} as const;

export const KEPT_LIST = {
  TASK_LIST_PLANS: { name: "taskList.plans", kind: KEPT_KIND.PLAN },
  TASK_LIST_AGENTS: { name: "taskList.agents", kind: KEPT_KIND.AGENT },
  SIDEBAR_SECTIONS: { name: "sidebar.sections", kind: KEPT_KIND.TASK_SECTIONS },
  SIDEBAR_PINS: { name: "sidebar.pins", kind: KEPT_KIND.REPOSITORY_PIN },
  WORKSPACES: { name: "workspaces", kind: KEPT_KIND.WORKSPACE },
  MEMBERS: { name: "members", kind: KEPT_KIND.WORKSPACE_PEOPLE },
  INVITATIONS: { name: "invitations", kind: KEPT_KIND.WORKSPACE_INVITATION },
  AUTOMATIONS: { name: "automations", kind: KEPT_KIND.AUTOMATION },
  INBOX: { name: "inbox", kind: KEPT_KIND.INBOX_ITEM },
} as const;
