import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  PRODUCT_SEND_KIND,
  PRODUCT_SEND_OUTCOME,
  type ProductSendKind,
  type ProductSendOutcome,
} from "@repo/features/analytics";
import { type FailureFacts, failureFactsSchema } from "@repo/features/failure-facts";
import { deadlinePassed, WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import { Predicate, Schema } from "effect";
import { ACT_KIND } from "./acts.js";

const isFailureFacts = Schema.is(failureFactsSchema);

export function sendKindOf<Input>(kind: string, input: Input): ProductSendKind | undefined {
  switch (kind) {
    case ACT_KIND.AGENTS_MESSAGE:
    case ACT_KIND.AGENTS_CHAT_SEND:
      return PRODUCT_SEND_KIND.AGENT_MESSAGE;
    case ACT_KIND.AGENTS_INBOX_ANSWER:
      return PRODUCT_SEND_KIND.INBOX_ANSWER;
    case ACT_KIND.AGENTS_INBOX_MESSAGE:
      return Predicate.hasProperty(input, "answers") && input.answers !== undefined
        ? PRODUCT_SEND_KIND.INBOX_ANSWER
        : PRODUCT_SEND_KIND.THREAD_POST;
    default:
      return undefined;
  }
}

export function untakenOutcome(facts: FailureFacts): ProductSendOutcome {
  switch (writeUntakenOf(facts)) {
    case WRITE_UNTAKEN.ALREADY_WRITTEN:
      return PRODUCT_SEND_OUTCOME.OK;
    case WRITE_UNTAKEN.REFUSED:
      return PRODUCT_SEND_OUTCOME.REFUSED;
    case WRITE_UNTAKEN.UNANSWERED:
      return deadlinePassed(facts) ? PRODUCT_SEND_OUTCOME.TIMEOUT : PRODUCT_SEND_OUTCOME.NETWORK;
  }
}

export function answeredOutcome<Answer>(answer: Answer): ProductSendOutcome {
  if (Predicate.hasProperty(answer, "failure")) {
    if (Predicate.hasProperty(answer, "cause") && isFailureFacts(answer.cause)) {
      return untakenOutcome(answer.cause);
    }

    const heldByOutbox = answer.failure === AGENT_CALL_FAILURE.UNANSWERED;

    return heldByOutbox ? PRODUCT_SEND_OUTCOME.OFFLINE_QUEUED : PRODUCT_SEND_OUTCOME.REFUSED;
  }

  if (!Predicate.hasProperty(answer, "taken")) return PRODUCT_SEND_OUTCOME.OK;

  if (answer.taken !== true) return PRODUCT_SEND_OUTCOME.REFUSED;

  const answeredByOutbox = !Predicate.hasProperty(answer, "txid") || answer.txid === undefined;

  return answeredByOutbox ? PRODUCT_SEND_OUTCOME.OFFLINE_QUEUED : PRODUCT_SEND_OUTCOME.OK;
}

export function rowWriteOutcome<Answer>(answer: Answer): ProductSendOutcome {
  if (Predicate.hasProperty(answer, "failure")) {
    if (Predicate.hasProperty(answer, "cause") && isFailureFacts(answer.cause)) {
      return untakenOutcome(answer.cause);
    }

    return answer.failure === AGENT_CALL_FAILURE.UNANSWERED
      ? PRODUCT_SEND_OUTCOME.NETWORK
      : PRODUCT_SEND_OUTCOME.REFUSED;
  }

  if (Predicate.hasProperty(answer, "taken") && answer.taken !== true) {
    return PRODUCT_SEND_OUTCOME.REFUSED;
  }

  const answeredByOutbox = !Predicate.hasProperty(answer, "txid") || answer.txid === undefined;

  return answeredByOutbox ? PRODUCT_SEND_OUTCOME.OFFLINE_QUEUED : PRODUCT_SEND_OUTCOME.OK;
}
