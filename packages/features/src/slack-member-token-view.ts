import type { SlackMemberTokenAnswer } from "@repo/wire/slack-member-token";
import { PRODUCT_NAME } from "./product-name.js";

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

export interface SlackRepliesStanding {
  readonly connected: boolean | undefined;
  readonly throughAgents: boolean;
  readonly failed: boolean;
}

export function slackRepliesApart(
  { connected, throughAgents, failed }: SlackRepliesStanding,
  agentsConnected: boolean,
): boolean {
  return (
    failed || (connected === true && !throughAgents) || (connected === false && agentsConnected)
  );
}
