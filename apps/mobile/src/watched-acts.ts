import type { ClientLink } from "@orpc/client";
import { PRODUCT_SEND_OUTCOME, type ProductSendOutcome } from "@repo/features/analytics";
import { actRefusalFacts, actRefusalSentence } from "@repo/host/contract";
import { untakenOutcome } from "@repo/host/send-outcome";

interface WatchedAct {
  readonly ended: (outcome: ProductSendOutcome) => void;
  readonly outcomeOf: <Answer>(answer: Answer) => ProductSendOutcome;
}

function thrownOutcome(cause: unknown): ProductSendOutcome {
  const facts = actRefusalFacts(cause);

  if (facts !== undefined) return untakenOutcome(facts);

  return actRefusalSentence(cause) === undefined
    ? PRODUCT_SEND_OUTCOME.NETWORK
    : PRODUCT_SEND_OUTCOME.REFUSED;
}

export function watchedActs(
  watchedAct: <Input>(kind: string | undefined, input: Input) => WatchedAct | undefined,
) {
  return <Context extends Record<never, never>>(
    link: ClientLink<Context>,
  ): ClientLink<Context> => ({
    call: (path, input, options) => {
      const watched = watchedAct(path[0], input);

      if (watched === undefined) return link.call(path, input, options);
      const sending = link.call(path, input, options);

      sending.then(
        (answer) => watched.ended(watched.outcomeOf(answer)),
        (cause: unknown) => watched.ended(thrownOutcome(cause)),
      );

      return sending;
    },
  });
}
