/**
 * agent-feedback.ts -- a note an agent acting for a member sends the founders, carried where the desktop's Send feedback goes.
 *
 * The member MCP server's `send_feedback` and the hosted `sendFeedback`
 * procedure, which `vespin feedback` calls, both run this one operation. It
 * posts the note to the same fixed endpoint the desktop's composer posts to
 * (`@repo/features/feedback`'s delivery, `apps/web/server/feedback.mjs`),
 * which forwards it as email to the founders and records it as a response
 * to the feedback survey, under that endpoint's own brake. The note is signed
 * with the member's name and address, as a person's is with "Include my name
 * and email" ticked, the name marked as an agent's and by which door it came,
 * so the founders read it as an agent's. Nothing of it is logged here.
 */

import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readAccountCredit } from "@repo/database/models/account-store";
import {
  FEEDBACK_KIND,
  FEEDBACK_LIMITS,
  type FeedbackSubmission,
  feedbackDelivery,
} from "@repo/features/feedback";
import { Effect } from "effect";
import type * as HttpClient from "effect/http/HttpClient";

/** Which door an agent's note came through, as its signature names it. */
export const AGENT_FEEDBACK_DOOR = {
  MCP: "MCP",
  CLI: "CLI",
  API: "API",
} as const;

export type AgentFeedbackDoor = (typeof AGENT_FEEDBACK_DOOR)[keyof typeof AGENT_FEEDBACK_DOOR];

/** What a note came to. */
export const AGENT_FEEDBACK = {
  SENT: "sent",
  /** The member's account is gone, so there is no one to sign it as. */
  NO_ACCOUNT: "no-account",
  /** The endpoint did not take it, in the words its delivery answered. */
  UNDELIVERED: "undelivered",
} as const;

export type AgentFeedbackAnswer =
  | { readonly kind: typeof AGENT_FEEDBACK.SENT }
  | { readonly kind: typeof AGENT_FEEDBACK.NO_ACCOUNT }
  | { readonly kind: typeof AGENT_FEEDBACK.UNDELIVERED; readonly reason: string };

/** The signature's name: the member's on one line, bounded so the mark always fits, then the mark. */
function agentSignature(name: string, door: AgentFeedbackDoor): string {
  const mark = ` (agent via ${door})`;
  const oneLine = name.replace(/\s+/g, " ").trim();

  return `${oneLine.slice(0, FEEDBACK_LIMITS.NAME_MAX_LENGTH - mark.length)}${mark}`;
}

/** Sends the member's agent's note to the founders, signed as the member's and marked as an agent's. */
export function sendAgentFeedback(
  userId: string,
  feedback: string,
  door: AgentFeedbackDoor,
): Effect.Effect<AgentFeedbackAnswer, StoreFailure, DatabaseServices | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const credit = yield* readAccountCredit(userId);

    if (credit === undefined) return { kind: AGENT_FEEDBACK.NO_ACCOUNT };

    const submission: FeedbackSubmission = {
      kind: FEEDBACK_KIND.FEEDBACK,
      message: feedback,
      name: agentSignature(credit.name, door),
      images: [],
    };

    // Note that an address past the endpoint's bound is left off, because the endpoint refuses the whole note for it.
    if (credit.email.length <= FEEDBACK_LIMITS.EMAIL_MAX_LENGTH) submission.email = credit.email;
    const result = yield* feedbackDelivery().deliver(submission);

    return result.delivered
      ? { kind: AGENT_FEEDBACK.SENT }
      : { kind: AGENT_FEEDBACK.UNDELIVERED, reason: result.reason ?? "" };
  });
}
