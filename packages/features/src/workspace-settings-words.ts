import { dayText } from "./time-format.js";
import { IRREVERSIBLE_WORDS } from "./words.js";
import {
  INVITATION_ROLE,
  WORKSPACE_INVITE_REFUSAL,
  type WorkspaceInvitation,
  type WorkspaceInviteRefusal,
  type WorkspaceInviteRefused,
} from "./workspace-invitation-wire.js";
import { WORKSPACE_ROLE_WORDS } from "./workspace-role.js";

export const NEW_WORKSPACE_WORDS = {
  TITLE: "New workspace",
  NAME: "Workspace name",
  INVITE: "Invite people",
} as const;

export const MEMBER_WORDS = {
  MAKE_ADMIN: "Make admin",
  MAKE_MEMBER: "Make member",
  MAKE_OWNER: "Make owner",
  REMOVE: "Remove from workspace",
  REMOVE_QUESTION: (name: string) => `Remove ${name} from this workspace?`,
  REMOVE_BODY: "They lose its tasks, agents, and inbox until they are invited again.",
  REMOVE_VERB: "Remove member",
  REMOVE_RUNNING: "Removing",
  YOU: "You",
} as const;

export const INVITATION_WORDS = {
  INVITE: NEW_WORKSPACE_WORDS.INVITE,
  INVITING: "Inviting",
  INVITE_TITLE: (workspace: string) => `Invite to ${workspace}`,
  EMAIL_PLACEHOLDER: "name@example.com",
  CANCEL: "Revoke invitation",
  CANCEL_QUESTION: "Revoke invitation?",
  CANCEL_BODY: (email: string) =>
    `The link sent to ${email} stops working. Inviting the address again sends a new one.`,
  CANCEL_RUNNING: "Revoking",
  INVITED_AS: (role: string) => `Invited as ${role}`,
  EMAILS: "Email addresses",
  SEND: "Invite",
} as const;

export function invitationLine({ role, expiresAt }: WorkspaceInvitation): string {
  return `${INVITATION_WORDS.INVITED_AS(WORKSPACE_ROLE_WORDS[role])}, expires ${dayText(Date.parse(expiresAt))}`;
}

export const ALREADY_INVITED_REFUSAL =
  "That address is already in this workspace or invited." as const;

export const WORKSPACE_INVITE_REFUSAL_WORDS = {
  [WORKSPACE_INVITE_REFUSAL.ALREADY_INVITED]: ALREADY_INVITED_REFUSAL,
  [WORKSPACE_INVITE_REFUSAL.INVALID_EMAIL]: "Not an email address",
  [WORKSPACE_INVITE_REFUSAL.LIMIT_REACHED]:
    "This workspace has reached its pending invitation limit.",
  [WORKSPACE_INVITE_REFUSAL.NOT_PERMITTED]: "Could not invite that address.",
} as const satisfies Record<WorkspaceInviteRefusal, string>;

export function workspaceInviteBatchRefusalWords(
  refused: readonly WorkspaceInviteRefused[],
  askedCount: number,
): string {
  if (refused.length === 1 && askedCount === 1 && refused[0] !== undefined) {
    return WORKSPACE_INVITE_REFUSAL_WORDS[refused[0].reason];
  }

  return refused
    .map((one) => `${one.email}: ${WORKSPACE_INVITE_REFUSAL_WORDS[one.reason]}`)
    .join(", ");
}

export const INVITATION_ROLES = [INVITATION_ROLE.MEMBER, INVITATION_ROLE.ADMIN] as const;

export const INVITATION_ROLE_DETAIL = {
  [INVITATION_ROLE.MEMBER]: "Works on the workspace's tasks and agents.",
  [INVITATION_ROLE.ADMIN]: "Also invites people and manages members and integrations.",
} as const satisfies Record<(typeof INVITATION_ROLES)[number], string>;

export const INVITED_ROLE_WORDS = {
  [INVITATION_ROLE.MEMBER]: "",
  [INVITATION_ROLE.ADMIN]: " as an admin",
} as const satisfies Record<(typeof INVITATION_ROLES)[number], string>;

export const INVITE_ADMIN_OWNER_ONLY = "Only the owner can invite an admin.";

export const WORKSPACE_READ_FAILED = {
  CONNECTIONS: "Couldn't load the workspace's Slack and Sentry.",
  MEMBERS: "Couldn't load the members.",
  INVITATIONS: "Couldn't load the invitations.",
  LINEAR: "Couldn't load the workspace's Linear.",
  SENTRY: "Couldn't load the workspace's Sentry.",
  SLACK_BOT: "Couldn't load the workspace's Slack bot.",
} as const;

export const LEAVE_WORDS = {
  PRESS: "Leave",
  LABEL: "Leave workspace",
  OWNER_HINT: "Transfer ownership before leaving.",
  RUNNING: "Leaving",
  QUESTION: (name: string) => `Leave ${name}?`,
  VERB: (name: string) => `Leave ${name}`,
  LEFT: (name: string) => `You left ${name}`,
  LINE: "You lose its tasks, agents, and inbox until someone invites you again.",
  TASKS: (name: string) => `Tasks you wrote stay in ${name}.`,
  AGENTS: "Agents you started that are still working stop.",
  AUTOMATIONS: "Automations you created stop running.",
  INVITATIONS: "Invitations you sent stay valid.",
  AUTOMATIONS_NAMED: (names: readonly string[]) =>
    names.length === 1
      ? `An automation you created stops running: ${names[0]}.`
      : `${names.length} automations you created stop running: ${names.join(", ")}.`,
  OWNER: "You're its owner. Make an admin the owner first, then you can leave.",
  OWNER_NO_ADMIN:
    "You're its owner. Make a member an admin, then make them the owner, and you can leave.",
  OWNER_ALONE:
    "You're its only member. Invite someone as an admin, then make them the owner, and you can leave. Or delete the workspace.",
  OWN: (name: string | undefined) =>
    name === undefined
      ? "Your own workspace isn't affected."
      : `Your own workspace, ${name}, isn't affected.`,
} as const;

export const TRANSFER_WORDS = {
  VERB: "Transfer ownership",
  RUNNING: "Transferring",
  BODY: "You become an admin. The new owner can change anyone's role and remove anyone, you included, and only they can give it back.",
  NEW_OWNER: "New owner",
} as const;

export function transferQuestionTitle(workspace: string, heir: string | undefined): string {
  return `Transfer ownership of ${workspace}${heir === undefined ? "" : ` to ${heir}`}?`;
}

export const WORKSPACE_DELETE_WORDS = {
  PRESS: "Delete",
  VERB: "Delete workspace",
  RUNNING: "Deleting",
  QUESTION: (name: string) => `Delete ${name}?`,
  DELETED: (name: string) => `${name} was deleted`,
  LINE: `Deletes it and everything in it for every member. ${IRREVERSIBLE_WORDS}`,
  GONE: "Its tasks, agents and their transcripts, automations, memory, and invitations are deleted for everyone.",
  AGENTS: "Agents still working in it stop.",
  STAYS: "The GitHub App, the Slack bot, and the Sentry integration stay installed.",
  INSTALLED:
    "The GitHub App, the Slack bot, and the Sentry integration stay installed on GitHub, Slack, and Sentry. Remove them there if you no longer need them.",
} as const;

export const WORKSPACE_URL_WORDS = {
  LABEL: "Workspace URL",
  ROW: "URL",
  FIELD: "URL path",
  CHANGE: "Change URL",
  SAVE: "Save",
  SAVING: "Saving",
} as const;

export const WORKSPACE_PHOTO_EDGE = 256;

export const PHOTO_WORDS = {
  ADD: "Add photo",
  CHANGE: "Change photo",
  REPLACE: "Replace photo",
  DELETE: "Delete photo",
  DELETE_QUESTION: (workspace: string) => `Delete ${workspace}'s photo?`,
  DELETE_BODY: "The workspace is marked by its first letter instead.",
  DELETE_RUNNING: "Deleting",
} as const;

export const PHOTO_REFUSAL = {
  KIND: (name: string) => `${name} isn't a PNG, JPEG, or WebP image.`,
  UNREADABLE: (name: string) => `${name} could not be read.`,
  TOO_LARGE: (name: string) => `${name} is too large for a workspace photo.`,
} as const;
