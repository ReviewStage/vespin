import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  PRODUCT_SEND_KIND,
  PRODUCT_SEND_OUTCOME,
  PRODUCT_SURFACE_EVENT,
  type ProductSendKind,
  type ProductSendOutcome,
  productLoadMilliseconds,
} from "@repo/features/analytics";
import type { FailureFacts } from "@repo/features/failure-facts";
import { deadlinePassed, WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import { ACT_KIND } from "@repo/host/acts";
import type { PortActKind } from "@repo/host/contract";
import type { QueryClient } from "@tanstack/react-query";
import {
  type ActResult,
  type ActVariables,
  actFailureFacts,
  actRefused,
  isDemoRefusal,
} from "./act.js";
import { appPlatform } from "./app-platform.js";
import { selectConnected } from "./connection.js";
import { appStateIn } from "./use-app-state.js";

type SendActKind =
  | typeof ACT_KIND.AGENTS_MESSAGE
  | typeof ACT_KIND.AGENTS_CHAT_SEND
  | typeof ACT_KIND.AGENTS_INBOX_MESSAGE
  | typeof ACT_KIND.AGENTS_INBOX_ANSWER;

function sendKindOf<Kind extends PortActKind>(
  kind: Kind,
  variables: ActVariables<Kind>,
): ProductSendKind | undefined {
  switch (kind) {
    case ACT_KIND.AGENTS_MESSAGE:
    case ACT_KIND.AGENTS_CHAT_SEND:
      return PRODUCT_SEND_KIND.AGENT_MESSAGE;
    case ACT_KIND.AGENTS_INBOX_ANSWER:
      return PRODUCT_SEND_KIND.INBOX_ANSWER;
    case ACT_KIND.AGENTS_INBOX_MESSAGE: {
      // SAFETY: the case above read the kind these variables are paired with.
      const { answers } = variables as ActVariables<typeof ACT_KIND.AGENTS_INBOX_MESSAGE>;

      return answers === undefined ? PRODUCT_SEND_KIND.THREAD_POST : PRODUCT_SEND_KIND.INBOX_ANSWER;
    }

    default:
      return undefined;
  }
}

function untakenOutcome(facts: FailureFacts): ProductSendOutcome {
  switch (writeUntakenOf(facts)) {
    case WRITE_UNTAKEN.ALREADY_WRITTEN:
      return PRODUCT_SEND_OUTCOME.OK;
    case WRITE_UNTAKEN.REFUSED:
      return PRODUCT_SEND_OUTCOME.REFUSED;
    case WRITE_UNTAKEN.UNANSWERED:
      return deadlinePassed(facts) ? PRODUCT_SEND_OUTCOME.TIMEOUT : PRODUCT_SEND_OUTCOME.NETWORK;
  }
}

function answeredOutcome(answer: ActResult<SendActKind>): ProductSendOutcome {
  if ("failure" in answer) {
    if (answer.cause !== undefined) return untakenOutcome(answer.cause);

    const heldByOutbox = answer.failure === AGENT_CALL_FAILURE.UNANSWERED;

    return heldByOutbox ? PRODUCT_SEND_OUTCOME.OFFLINE_QUEUED : PRODUCT_SEND_OUTCOME.REFUSED;
  }

  if (!("taken" in answer)) return PRODUCT_SEND_OUTCOME.OK;

  if (!answer.taken) return PRODUCT_SEND_OUTCOME.REFUSED;

  const answeredByOutbox = answer.txid === undefined;

  return answeredByOutbox ? PRODUCT_SEND_OUTCOME.OFFLINE_QUEUED : PRODUCT_SEND_OUTCOME.OK;
}

function thrownOutcome(cause: unknown): ProductSendOutcome {
  const facts = actFailureFacts(cause);

  if (facts !== undefined) return untakenOutcome(facts);

  return actRefused(cause) ? PRODUCT_SEND_OUTCOME.REFUSED : PRODUCT_SEND_OUTCOME.NETWORK;
}

export function countedSend<Kind extends PortActKind>(
  kind: Kind,
  variables: ActVariables<Kind>,
  client: QueryClient,
  send: () => Promise<ActResult<Kind>>,
): Promise<ActResult<Kind>> {
  const sendKind = sendKindOf(kind, variables);

  if (sendKind === undefined) return send();
  const startedAt = performance.now();

  const count = (outcome: ProductSendOutcome) =>
    appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.SEND_RESULT, {
      send_kind: sendKind,
      send_outcome: outcome,
      send_ms: productLoadMilliseconds(performance.now() - startedAt),
    });

  const state = appStateIn(client);

  if (state !== undefined && !selectConnected(state)) {
    const sending = send();
    count(PRODUCT_SEND_OUTCOME.OFFLINE_QUEUED);

    return sending;
  }

  return send().then(
    (answer) => {
      // SAFETY: `sendKindOf` names a kind only for the sends `SendActKind` lists.
      count(answeredOutcome(answer as ActResult<SendActKind>));

      return answer;
    },
    (cause: unknown) => {
      if (!isDemoRefusal(cause)) count(thrownOutcome(cause));

      throw cause;
    },
  );
}
