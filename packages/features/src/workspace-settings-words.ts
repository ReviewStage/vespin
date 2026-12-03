/**
 * workspace-settings-words.ts -- what Settings › Workspace says about its members, its invitations, and leaving, on the desktop, the web, and the iOS app alike.
 */

import { WORKSPACE_CALL_FAILURE } from "./workspace-call.js";
import { INVITATION_ROLE } from "./workspace-invitation-wire.js";

/**
 * What making a workspace says wherever it is made or offered, setup's team
 * step, New workspace, and the switcher's menu alike: its title, its name's
 * field, and the invite of others into it.
 */
export const NEW_WORKSPACE_WORDS = {
  TITLE: "New workspace",
  NAME: "Workspace name",
  INVITE: "Invite people",
} as const;

/** What a member's ⋯ offers and what its removal asks, the role changes the owner's alone. */
export const MEMBER_WORDS = {
  MAKE_ADMIN: "Make admin",
  MAKE_MEMBER: "Make member",
  MAKE_OWNER: "Make owner",
  /** The member's removal, which the menu item says. */
  REMOVE: "Remove from workspace",
  REMOVE_QUESTION: (name: string) => `Remove ${name} from this workspace?`,
  REMOVE_BODY: "They lose its tasks, agents, and inbox until they are invited again.",
  REMOVE_VERB: "Remove member",
  REMOVE_RUNNING: "Removing",
  /** The badge on the reader's own row. */
  YOU: "You",
} as const;

/** What a pending invitation's row, its cancel, and its card say. */
export const INVITATION_WORDS = {
  INVITE: NEW_WORKSPACE_WORDS.INVITE,
  /** An invite's act where the reader may choose its role, the role named. */
  INVITE_AS: (role: string) => `Invite as ${role.toLowerCase()}`,
  INVITING: "Inviting",
  INVITE_TITLE: (workspace: string) => `Invite to ${workspace}`,
  EMAIL_PLACEHOLDER: "name@example.com",
  CANCEL: "Revoke invitation",
  CANCEL_QUESTION: "Revoke invitation?",
  CANCEL_BODY: (email: string) =>
    `The link sent to ${email} stops working. Inviting the address again sends a new one.`,
  CANCEL_RUNNING: "Revoking",
  /** The line under an invited address, its role named first. */
  INVITED_AS: (role: string) => `Invited as ${role}`,
} as const;

/** The roles an invitation offers, in the order a card draws them, the default first. */
export const INVITATION_ROLES = [INVITATION_ROLE.MEMBER, INVITATION_ROLE.ADMIN] as const;

/** What each role an invitation offers may do, the line under its name. */
export const INVITATION_ROLE_DETAIL = {
  [INVITATION_ROLE.MEMBER]: "Works on the workspace's tasks and agents.",
  [INVITATION_ROLE.ADMIN]: "Also invites people and manages members and integrations.",
} as const satisfies Record<(typeof INVITATION_ROLES)[number], string>;

/** The role an invitation offers, as its email and its page say it after "invited you": nothing for a member. */
export const INVITED_ROLE_WORDS = {
  [INVITATION_ROLE.MEMBER]: "",
  [INVITATION_ROLE.ADMIN]: " as an admin",
} as const satisfies Record<(typeof INVITATION_ROLES)[number], string>;

/** Why Admin is stepped back for a reader who is not the owner. */
export const INVITE_ADMIN_OWNER_ONLY = "Only the owner can invite an admin.";

/** What a list's line says where its read did not land. */
export const WORKSPACE_READ_FAILED = {
  MEMBERS: "The members could not be read.",
  INVITATIONS: "The invitations could not be read.",
  SENTRY: "The workspace's Sentry could not be read.",
  SLACK_BOT: "The workspace's Slack bot could not be read.",
} as const;

/**
 * What the leave says: the row's line, and the question's body and what it
 * names as staying and stopping. Tasks and agents are the workspace's; an
 * agent's every step runs as its starter, read through their membership, so
 * one still working when its starter leaves stops at its next step, and a
 * run of an automation starts as its creator, so one whose creator left
 * fails as `creator-left`.
 */
export const LEAVE_WORDS = {
  PRESS: "Leave",
  RUNNING: "Leaving",
  /** The question's title and its act, the workspace's name in both. */
  QUESTION: (name: string) => `Leave ${name}?`,
  VERB: (name: string) => `Leave ${name}`,
  /** The toast once the leave has landed, the workspace's name in it, so it stays masked in a recording. */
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
  /** The owner of a workspace no one else is in, who has no member to promote: only an admin can be handed it. */
  OWNER_ALONE:
    "You're its only member. Invite someone as an admin, then make them the owner, and you can leave. Or delete it.",
  /** The same on the iOS app, which has no Delete: it says where the workspace can be deleted. */
  OWNER_ALONE_ELSEWHERE:
    "You're its only member. Invite someone as an admin, then make them the owner, and you can leave. Or delete it on the desktop or the web.",
  OWN: (name: string | undefined) =>
    name === undefined
      ? "Your own workspace isn't affected."
      : `Your own workspace, ${name}, isn't affected.`,
} as const;

/** What the handover says: its press, its question's body, its running verb, and the field naming whom it goes to. The old owner becomes an admin, one way. */
export const TRANSFER_WORDS = {
  VERB: "Transfer ownership",
  RUNNING: "Transferring",
  BODY: "You become an admin. The new owner can change anyone's role and remove anyone, you included, and only they can give it back.",
  NEW_OWNER: "New owner",
} as const;

/** The handover's question: its title names the new owner where the door already knows them. */
export function transferQuestionTitle(workspace: string, heir: string | undefined): string {
  return `Transfer ownership of ${workspace}${heir === undefined ? "" : ` to ${heir}`}?`;
}

/** How many pixels a side a workspace's photo is drawn to before it is sent: well past the largest tile's 32, so it stays sharp on a Retina screen. */
export const WORKSPACE_PHOTO_EDGE = 256;

/** What a workspace's photo offers, and what its removal asks. */
export const PHOTO_WORDS = {
  ADD: "Add photo",
  CHANGE: "Change photo",
  REPLACE: "Replace photo",
  DELETE: "Delete photo",
  DELETE_QUESTION: (workspace: string) => `Delete ${workspace}'s photo?`,
  DELETE_BODY: "The workspace is marked by its first letter instead.",
  DELETE_RUNNING: "Deleting",
} as const;

/** Why a picked picture did not become the workspace's photo, in the words said under its row. */
export const PHOTO_REFUSAL = {
  KIND: (name: string) => `${name} isn't a PNG, JPEG, or WebP image.`,
  UNREADABLE: (name: string) => `${name} could not be read.`,
  TOO_LARGE: (name: string) => `${name} is too large for a workspace photo.`,
} as const;

/** What Settings › Slack says where the team's channels could not be read, by the refusal the read named. */
const SLACK_CHANNELS_REFUSED = new Map<string, string>([
  [WORKSPACE_CALL_FAILURE.NOT_FOUND, "This workspace is no longer available to you."],
  [
    WORKSPACE_CALL_FAILURE.NOT_PERMITTED,
    "Only the workspace's owners and admins can see its Slack channels.",
  ],
]);

/** Why the Slack team's channels could not be read: the refusal named in words, and the generic line for a failure with no named reason. */
export function slackChannelsFailedWords(refusal: string | undefined): string {
  return (
    (refusal === undefined ? undefined : SLACK_CHANNELS_REFUSED.get(refusal)) ??
    "Could not read the Slack team's channels."
  );
}
