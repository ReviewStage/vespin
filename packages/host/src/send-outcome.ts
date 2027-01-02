import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { PRODUCT_SEND_OUTCOME, type ProductSendOutcome } from "@repo/features/analytics";
import { type FailureFacts, failureFactsSchema } from "@repo/features/failure-facts";
import { deadlinePassed, WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import { Predicate, Schema } from "effect";

const isFailureFacts = Schema.is(failureFactsSchema);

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
