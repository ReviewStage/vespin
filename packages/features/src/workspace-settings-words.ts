import { INTEGRATION_PROVIDER } from "./integration-wire.js";
import { andList } from "./words.js";
import { WORKSPACE_CALL_FAILURE } from "./workspace-call.js";
import type { WorkspaceIntegrations } from "./workspace-integrations-live.js";
import { INVITATION_ROLE } from "./workspace-invitation-wire.js";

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
  INVITE_AS: (role: string) => `Invite as ${role.toLowerCase()}`,
  INVITING: "Inviting",
  INVITE_TITLE: (workspace: string) => `Invite to ${workspace}`,
  EMAIL_PLACEHOLDER: "name@example.com",
  CANCEL: "Revoke invitation",
  CANCEL_QUESTION: "Revoke invitation?",
  CANCEL_BODY: (email: string) =>
    `The link sent to ${email} stops working. Inviting the address again sends a new one.`,
  CANCEL_RUNNING: "Revoking",
  INVITED_AS: (role: string) => `Invited as ${role}`,
} as const;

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
  CONNECTIONS: "The workspace's Slack and Sentry could not be read.",
  MEMBERS: "The members could not be read.",
  INVITATIONS: "The invitations could not be read.",
  LINEAR: "The workspace's Linear could not be read.",
  SENTRY: "The workspace's Sentry could not be read.",
  SLACK_BOT: "The workspace's Slack bot could not be read.",
} as const;

export const LEAVE_WORDS = {
  PRESS: "Leave",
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
    "You're its only member. Invite someone as an admin, then make them the owner, and you can leave. Or delete it.",
  OWNER_ALONE_ELSEWHERE:
    "You're its only member. Invite someone as an admin, then make them the owner, and you can leave. Or delete it on the desktop or the web.",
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

export const PULL_REQUEST_FOOTER_WORDS = {
  HEADING: "Pull requests",
  LABEL: "Say where an agent's work started",
  DETAIL:
    "End each pull request an agent opens with one line linking where it was asked, the agent's page, and who asked for it.",
  LOCKED: "Only an owner or admin can change this",
} as const;

export const PERSISTENT_REASONING_WORDS = {
  HEADING: "Agents",
  LABEL: "Persistent reasoning",
  DETAIL:
    "Let agents on GPT-6.3 Astra pick Persistent effort, which keeps working on long-running tasks.",
} as const;

export function transferQuestionTitle(workspace: string, heir: string | undefined): string {
  return `Transfer ownership of ${workspace}${heir === undefined ? "" : ` to ${heir}`}?`;
}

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

const SLACK_CHANNELS_REFUSED = new Map<string, string>([
  [WORKSPACE_CALL_FAILURE.NOT_FOUND, "This workspace is no longer available to you."],
  [
    WORKSPACE_CALL_FAILURE.NOT_PERMITTED,
    "Only the workspace's owners and admins can see its Slack channels.",
  ],
]);

export function slackChannelsFailedWords(refusal: string | undefined): string {
  return (
    (refusal === undefined ? undefined : SLACK_CHANNELS_REFUSED.get(refusal)) ??
    "Could not read the Slack team's channels. If the bot was removed from Slack, disconnect Slack below and connect it again."
  );
}

const WORKSPACE_CONNECTION_DOES = {
  [INTEGRATION_PROVIDER.GITHUB]: "The repositories agents work in",
  [INTEGRATION_PROVIDER.SLACK]: "Start agents from Slack and hear back there",
  [INTEGRATION_PROVIDER.SENTRY]: "Alerts and new issues start automations",
  [INTEGRATION_PROVIDER.LINEAR]: "Issues and comments start automations",
} as const;

const ASK_TO_CONNECT = "Ask an owner or admin to connect it.";

export function unconnectedServiceWords(
  service: keyof typeof WORKSPACE_CONNECTION_DOES,
  manages: boolean,
): string {
  const does = WORKSPACE_CONNECTION_DOES[service];

  return manages ? does : `${does}. ${ASK_TO_CONNECT}`;
}

const SENTRY_UNNAMED_LINE = "Its alerts and new issues start automations";

export const LINEAR_STARTS = "issues and comments start automations";

export function connectedServiceWords(
  service:
    | typeof INTEGRATION_PROVIDER.SLACK
    | typeof INTEGRATION_PROVIDER.SENTRY
    | typeof INTEGRATION_PROVIDER.LINEAR,
  integrations: WorkspaceIntegrations,
  manages: boolean,
): string {
  if (service === INTEGRATION_PROVIDER.SLACK) {
    const { team } = integrations.slack;

    return team === undefined
      ? unconnectedServiceWords(service, manages)
      : `The ${team.name} workspace`;
  }

  if (service === INTEGRATION_PROVIDER.LINEAR) {
    const { organizations } = integrations.linear;

    if (organizations.length === 0) return unconnectedServiceWords(service, manages);

    const names = organizations.flatMap((one) => (one.name === undefined ? [] : [one.name]));

    return names.length === 0 ? `Its ${LINEAR_STARTS}` : `${andList(names)}'s ${LINEAR_STARTS}`;
  }

  const { installations } = integrations.sentry;

  if (installations.length === 0) return unconnectedServiceWords(service, manages);

  const accounts = installations.flatMap((one) => (one.account === undefined ? [] : [one.account]));

  return accounts.length === 0
    ? SENTRY_UNNAMED_LINE
    : `${andList(accounts)}'s alerts and new issues start automations`;
}
