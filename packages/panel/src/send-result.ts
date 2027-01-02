import {
  PRODUCT_SEND_OUTCOME,
  PRODUCT_SURFACE_EVENT,
  type ProductSendOutcome,
  productLoadMilliseconds,
} from "@repo/features/analytics";
import type { PortActKind } from "@repo/host/contract";
import { answeredOutcome, sendKindOf, untakenOutcome } from "@repo/host/send-outcome";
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
      count(answeredOutcome(answer));

      return answer;
    },
    (cause: unknown) => {
      if (!isDemoRefusal(cause)) count(thrownOutcome(cause));

      throw cause;
    },
  );
}
