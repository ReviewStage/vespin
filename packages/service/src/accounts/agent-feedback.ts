import { createHmac } from "node:crypto";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAccountCredit } from "@repo/database/models/account-store";
import {
  FEEDBACK_KIND,
  FEEDBACK_LIMITS,
  FEEDBACK_MEMBER_HEADER,
  FEEDBACK_MEMBER_SIGNATURE_PURPOSE,
  type FeedbackSubmission,
  feedbackDelivery,
  isReplyableEmail,
} from "@repo/features/feedback";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Config, Effect, Option, Redacted } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { RESEND } from "./resend.js";

export const AGENT_FEEDBACK_DOOR = {
  MCP: "MCP",
  CLI: "CLI",
  API: "API",
  AGENT: PRODUCT_NAME,
} as const;

export type AgentFeedbackDoor = (typeof AGENT_FEEDBACK_DOOR)[keyof typeof AGENT_FEEDBACK_DOOR];

export const AGENT_FEEDBACK = {
  SENT: "sent",
  NO_ACCOUNT: "no-account",
  UNDELIVERED: "undelivered",
} as const;

export type AgentFeedbackAnswer =
  | { readonly kind: typeof AGENT_FEEDBACK.SENT; readonly replyable: boolean }
  | { readonly kind: typeof AGENT_FEEDBACK.NO_ACCOUNT }
  | { readonly kind: typeof AGENT_FEEDBACK.UNDELIVERED; readonly reason: string };

function agentSignature(name: string, door: AgentFeedbackDoor): string {
  const mark = ` (agent via ${door})`;
  const oneLine = name.replace(/\s+/g, " ").trim();

  return `${oneLine.slice(0, FEEDBACK_LIMITS.NAME_MAX_LENGTH - mark.length)}${mark}`;
}

const memberHeaders = (userId: string) =>
  Effect.map(
    Config.option(Config.Redacted(RESEND.API_KEY_ENVIRONMENT)).pipe(
      Effect.orElseSucceed(() => Option.none()),
    ),
    (key): Record<string, string> | undefined => {
      const secret = Option.getOrUndefined(Option.map(key, Redacted.value))?.trim();

      if (!secret) return undefined;

      const signature = createHmac("sha256", secret)
        .update(`${FEEDBACK_MEMBER_SIGNATURE_PURPOSE}\n${userId}`)
        .digest("hex");

      return {
        [FEEDBACK_MEMBER_HEADER.ID]: userId,
        [FEEDBACK_MEMBER_HEADER.SIGNATURE]: signature,
      };
    },
  );

export const FEEDBACK_UNREPLYABLE_NOTE =
  "Sent, but the account's email cannot receive a reply and no `replyTo` was given.";

interface AgentFeedbackNote {
  readonly feedback: string;
  readonly replyTo?: string | undefined;
}

export function sendAgentFeedback(
  userId: string,
  { feedback, replyTo }: AgentFeedbackNote,
  door: AgentFeedbackDoor,
): Effect.Effect<AgentFeedbackAnswer, StoreFailure, DatabaseServices | HttpClient.HttpClient> {
  return Effect.gen(function* () {
    const credit = yield* readAccountCredit(yield* memberDb(userId));

    if (credit === undefined) return { kind: AGENT_FEEDBACK.NO_ACCOUNT };

    const submission: FeedbackSubmission = {
      kind: FEEDBACK_KIND.FEEDBACK,
      message: feedback,
      name: agentSignature(credit.name, door),
      images: [],
    };

    if (credit.email.length <= FEEDBACK_LIMITS.EMAIL_MAX_LENGTH) submission.email = credit.email;

    if (replyTo !== undefined) submission.replyTo = replyTo;
    const result = yield* feedbackDelivery().deliver(submission, yield* memberHeaders(userId));

    return result.delivered
      ? {
          kind: AGENT_FEEDBACK.SENT,
          replyable: isReplyableEmail(replyTo ?? submission.email ?? ""),
        }
      : { kind: AGENT_FEEDBACK.UNDELIVERED, reason: result.reason ?? "" };
  });
}
