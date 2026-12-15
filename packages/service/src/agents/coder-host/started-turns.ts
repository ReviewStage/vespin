import { StartedTurnListener } from "@repo/database/models/writer";
import { Effect, Layer, Option } from "effect";
import { afterResponse } from "../../http/after-response.js";
import { ApnsSender } from "../../push/apns.js";
import { refreshLiveActivitiesOfTurn } from "../../push/live-activities.js";
import { outsideTransaction } from "./outside-transaction.js";

export const startedTurnListener: Layer.Layer<StartedTurnListener> = Layer.effect(
  StartedTurnListener,
  Effect.gen(function* () {
    const apns = yield* Effect.serviceOption(ApnsSender);

    return {
      heard: (turn) =>
        Option.match(apns, {
          onNone: () => Effect.void,
          onSome: (sender) =>
            afterResponse(
              "a started turn's live activity",
              outsideTransaction(
                refreshLiveActivitiesOfTurn(turn).pipe(Effect.provideService(ApnsSender, sender)),
              ),
            ),
        }),
    };
  }),
);
