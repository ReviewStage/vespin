export const KEPT_KIND = {
  PLAN: "plan",
  AGENT: "agent",
  TASK_SECTIONS: "taskSections",
  REPOSITORY_PIN: "repositoryPin",
  WORKSPACE: "workspace",
  WORKSPACE_MEMBER: "workspaceMember",
  WORKSPACE_FORMER: "workspaceFormer",
  WORKSPACE_INVITATION: "workspaceInvitation",
  AUTOMATION: "automation",
  INBOX_ITEM: "inboxItem",
} as const;

export const KEPT_LIST = {
  TASK_LIST_PLANS: { name: "taskList.plans", kind: KEPT_KIND.PLAN },
  TASK_LIST_AGENTS: { name: "taskList.agents", kind: KEPT_KIND.AGENT },
  COLD_PLANS: { name: "coldTasks.plans", kind: KEPT_KIND.PLAN },
  COLD_AGENTS: { name: "coldTasks.agents", kind: KEPT_KIND.AGENT },
  SIDEBAR_SECTIONS: { name: "sidebar.sections", kind: KEPT_KIND.TASK_SECTIONS },
  SIDEBAR_PINS: { name: "sidebar.pins", kind: KEPT_KIND.REPOSITORY_PIN },
  WORKSPACES: { name: "workspaces", kind: KEPT_KIND.WORKSPACE },
  MEMBERS: { name: "workspaceMembers", kind: KEPT_KIND.WORKSPACE_MEMBER },
  FORMER: { name: "workspaceFormer", kind: KEPT_KIND.WORKSPACE_FORMER },
  INVITATIONS: { name: "invitations", kind: KEPT_KIND.WORKSPACE_INVITATION },
  AUTOMATIONS: { name: "automations", kind: KEPT_KIND.AUTOMATION },
  INBOX: { name: "inbox", kind: KEPT_KIND.INBOX_ITEM },
} as const;
