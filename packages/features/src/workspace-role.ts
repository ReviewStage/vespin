import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMember,
  type WorkspaceRole,
} from "./workspace-wire.js";

export const MANAGING_ROLES: readonly WorkspaceRole[] = [
  WORKSPACE_ROLE.OWNER,
  WORKSPACE_ROLE.ADMIN,
];

export function managesAs(role: WorkspaceRole): boolean {
  return MANAGING_ROLES.includes(role);
}

export function managesWorkspace(workspace: Workspace): boolean {
  return managesAs(workspace.role);
}

export function takesOverAutomation(
  creatorLeft: boolean,
  workspace: Workspace | undefined,
): boolean {
  return creatorLeft && workspace !== undefined && managesWorkspace(workspace);
}

export const WORKSPACE_ROLE_WORDS = {
  [WORKSPACE_ROLE.OWNER]: "Owner",
  [WORKSPACE_ROLE.ADMIN]: "Admin",
  [WORKSPACE_ROLE.MEMBER]: "Member",
} as const satisfies Record<WorkspaceRole, string>;

export function removesMember(reader: WorkspaceRole, role: WorkspaceRole): boolean {
  if (reader === WORKSPACE_ROLE.OWNER) return role !== WORKSPACE_ROLE.OWNER;

  return reader === WORKSPACE_ROLE.ADMIN && role === WORKSPACE_ROLE.MEMBER;
}

export interface MemberActs {
  readonly promote: boolean;
  readonly demote: boolean;
  readonly transfer: boolean;
  readonly remove: boolean;
}

export function memberActs(
  workspace: Workspace,
  member: WorkspaceMember,
  self: boolean,
): MemberActs {
  const owner = workspace.role === WORKSPACE_ROLE.OWNER && !self;
  const admin = member.role === WORKSPACE_ROLE.ADMIN;

  return {
    promote: owner && member.role === WORKSPACE_ROLE.MEMBER,
    demote: owner && admin,
    transfer: owner && admin && workspace.personal !== true,
    remove: !self && removesMember(workspace.role, member.role),
  };
}
