import {
  PRODUCT_EVENT,
  PRODUCT_JOURNEY,
  type ProductEvent,
  type ProductJourney,
  productLoadMilliseconds,
} from "@repo/features/analytics";
import { ACT_KIND } from "@repo/host/acts";
import { answeredOutcome, rowWriteOutcome, sendKindOf } from "@repo/host/send-outcome";
import { Predicate } from "effect";
import { watchedActs } from "./watched-acts.js";

interface JourneySeams {
  readonly capture: (event: ProductEvent) => void;
  readonly connected: () => boolean;
  readonly build: { readonly app_build: string } | undefined;
}

function journeyOf<Input>(kind: string, input: Input): ProductJourney | undefined {
  switch (kind) {
    case ACT_KIND.AGENTS_INBOX_READ_STATE:
      return Predicate.hasProperty(input, "unread") && input.unread === false
        ? PRODUCT_JOURNEY.ITEM_READ
        : undefined;
    case ACT_KIND.AGENTS_INBOX_CLOSE:
      return PRODUCT_JOURNEY.ITEM_RESOLVE;
    case ACT_KIND.TASKS_START:
      return PRODUCT_JOURNEY.TASK_CREATE;
    default:
      return undefined;
  }
}

export function watchJourneysOver({ capture, connected, build }: JourneySeams) {
  return watchedActs(connected, (kind, input) => {
    if (kind === undefined) return undefined;
    const startedAt = performance.now();
    const waited = () => productLoadMilliseconds(performance.now() - startedAt);
    const sendKind = sendKindOf(kind, input);

    if (sendKind !== undefined) {
      return {
        ended: (outcome) =>
          capture({
            name: PRODUCT_EVENT.SEND_RESULT,
            at: Date.now(),
            properties: {
              send_kind: sendKind,
              send_outcome: outcome,
              send_ms: waited(),
              ...build,
            },
          }),
        outcomeOf: answeredOutcome,
        keptOffline: true,
      };
    }

    const journey = journeyOf(kind, input);

    if (journey === undefined) return undefined;

    return {
      ended: (outcome) =>
        capture({
          name: PRODUCT_EVENT.JOURNEY_END,
          at: Date.now(),
          properties: {
            journey,
            journey_outcome: outcome,
            journey_ms: waited(),
            ...build,
          },
        }),
      outcomeOf: rowWriteOutcome,
      keptOffline: true,
    };
  });
}
