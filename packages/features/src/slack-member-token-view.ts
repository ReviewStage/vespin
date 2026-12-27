import { PRODUCT_NAME } from "./product-name.js";
import type { SlackMemberTokenAnswer } from "./slack-member-token-wire.js";
import type { WorkspaceIntegrations, WorkspaceSlack } from "./workspace-integrations-live.js";
import type { Workspace } from "./workspace-wire.js";

export const SLACK_MEMBER_TOKEN_WORDS = {
  CONNECTED: `Your replies and reactions from ${PRODUCT_NAME} show in Slack as you.`,
  UNCONNECTED: `Your replies and reactions stay in ${PRODUCT_NAME}. Connect to send them to Slack as you.`,
  THROUGH_AGENTS: `Your replies and reactions from ${PRODUCT_NAME} show in Slack as you, through the Slack sign-in your agents use.`,
  CONNECT: "Connect",
  READ_FAILED: "Couldn't check whether your Slack account is connected.",
  DISCONNECT: "Disconnect",
  DISCONNECT_FAILED: "Your Slack account could not be disconnected. Try again.",
} as const;

export type SlackMemberTokenRead = SlackMemberTokenAnswer | { readonly failure: string };

export interface ConnectedSlack {
  readonly workspace: Workspace;
  readonly team: NonNullable<WorkspaceSlack["team"]>;
}

export function connectedSlacks(
  workspaces: readonly Workspace[],
  integrationsOf: (workspaceId: string) => WorkspaceIntegrations | undefined,
): readonly ConnectedSlack[] {
  return workspaces.flatMap((workspace) => {
    const slack = integrationsOf(workspace.id)?.slack;

    return slack?.configured === true && slack.team !== undefined
      ? [{ workspace, team: slack.team }]
      : [];
  });
}

export function slackMemberThroughAgents(answer: SlackMemberTokenRead | undefined): boolean {
  return answer !== undefined && !("failure" in answer) && answer.throughAgents === true;
}

export function slackMemberConnected(
  answer: SlackMemberTokenRead | undefined,
): boolean | undefined {
  return answer === undefined || "failure" in answer ? undefined : answer.connected;
}

export function slackMemberLine(
  answer: SlackMemberTokenRead | undefined,
  readFailed: boolean,
): string | undefined {
  const connected = slackMemberConnected(answer);

  if (connected === undefined) {
    return readFailed ? SLACK_MEMBER_TOKEN_WORDS.READ_FAILED : undefined;
  }

  if (slackMemberThroughAgents(answer)) return SLACK_MEMBER_TOKEN_WORDS.THROUGH_AGENTS;

  return connected ? SLACK_MEMBER_TOKEN_WORDS.CONNECTED : SLACK_MEMBER_TOKEN_WORDS.UNCONNECTED;
}
