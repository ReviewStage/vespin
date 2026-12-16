export const WORKSPACE_RULE_STATE = {
  PINNED: "pinned",
  PROPOSED: "proposed",
} as const;

export type WorkspaceRuleState = (typeof WORKSPACE_RULE_STATE)[keyof typeof WORKSPACE_RULE_STATE];
