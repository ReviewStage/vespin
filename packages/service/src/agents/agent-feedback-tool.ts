import type { DatabaseServices } from "@repo/database/core/query";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { FEEDBACK_LIMITS } from "@repo/features/feedback";
import { agentFeedbackRequestSchema } from "@repo/features/feedback-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Result, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  AGENT_FEEDBACK,
  AGENT_FEEDBACK_DOOR,
  FEEDBACK_UNREPLYABLE_NOTE,
  sendAgentFeedback,
} from "../accounts/agent-feedback.js";
import { ACTION_RESULT_STATUS, type UnparsedWireValue } from "../core.js";
import {
  type AgentReadCall,
  agentToolRejected,
  callerUserId,
  orStoreRefusal,
} from "./agent-tools.js";

const SEND_FEEDBACK_INPUT = Schema.Struct({
  feedback: describeWire(
    agentFeedbackRequestSchema.fields.feedback,
    `What to tell the people who make ${PRODUCT_NAME}, in plain words: what you or the ` +
      "developer were doing, which tool or screen it was about, what went wrong or was missing, " +
      "and what would have worked better.",
  ),
  replyTo: Schema.optionalKey(
    describeWire(
      agentFeedbackRequestSchema.fields.replyTo.schema,
      "An address the developer gave for replies, when their account's email cannot receive " +
        "them, such as a self-hosted `.local` one. Never guess it.",
    ),
  ),
});

const readSendFeedbackInput = Schema.decodeUnknownResult(SEND_FEEDBACK_INPUT);

const SEND_FEEDBACK_REFUSAL = {
  UNREADABLE: `Not sent: give the \`feedback\` in words, at most ${FEEDBACK_LIMITS.MESSAGE_MAX_LENGTH} characters, and any \`replyTo\` as an email address that can receive mail.`,
  NO_ACCOUNT: "Not sent: the developer's account is gone.",
  UNDELIVERED: (reason: string) => `Not sent: ${reason}`.trim(),
} as const;

export const SEND_FEEDBACK_TOOL = {
  name: AGENT_TOOL.SEND_FEEDBACK,
  description:
    `Send feedback about ${PRODUCT_NAME} itself to the people who make it: a bug, a tool that ` +
    "failed or answered something wrong, something awkward or missing, or a request, yours or " +
    "the developer's. It is signed with the developer's name and email, marked as sent by a " +
    `${PRODUCT_NAME} agent, and lands with the ${PRODUCT_NAME} team, who read it and may reply ` +
    "by email. One call per point, in your own words; never include a credential or anything " +
    "private of the developer's. Answers `accepted` once it is sent, or `rejected` and why.",
  inputSchema: SEND_FEEDBACK_INPUT,
} as const;

export function runSendFeedback(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices | HttpClient.HttpClient> {
  const read = readSendFeedbackInput(input);

  if (Result.isFailure(read)) {
    return Effect.succeed(agentToolRejected(SEND_FEEDBACK_REFUSAL.UNREADABLE));
  }

  return orStoreRefusal(
    Effect.map(
      sendAgentFeedback(callerUserId(call.caller), read.success, AGENT_FEEDBACK_DOOR.AGENT),
      (answer) => {
        switch (answer.kind) {
          case AGENT_FEEDBACK.NO_ACCOUNT:
            return agentToolRejected(SEND_FEEDBACK_REFUSAL.NO_ACCOUNT);
          case AGENT_FEEDBACK.UNDELIVERED:
            return agentToolRejected(SEND_FEEDBACK_REFUSAL.UNDELIVERED(answer.reason));
          case AGENT_FEEDBACK.SENT:
            return {
              status: ACTION_RESULT_STATUS.ACCEPTED,
              ...(answer.replyable ? undefined : { note: FEEDBACK_UNREPLYABLE_NOTE }),
            };
        }
      },
    ),
  );
}
