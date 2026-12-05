import assert from "node:assert/strict";
import { describe, it } from "@effect/vitest";
import { ConfigProvider, Effect, Layer, Redacted } from "effect";
import {
  BILLING_ENVIRONMENT,
  BillingEnvironment,
  billingEnvironment,
} from "./billing-environment.js";

const METRONOME_ACCOUNT = {
  [BILLING_ENVIRONMENT.METRONOME_API_TOKEN]: "metronome-test-token",
  [BILLING_ENVIRONMENT.METRONOME_RATE_CARD_ID]: "rate-card-test",
  [BILLING_ENVIRONMENT.METRONOME_CREDIT_PRODUCT_ID]: "credit-product-test",
};

function metronomeOver(variables: Record<string, string>) {
  return Effect.map(BillingEnvironment, (environment) => environment.metronome).pipe(
    Effect.provide(
      billingEnvironment.pipe(
        Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(variables))),
      ),
    ),
  );
}

describe("billing environment", () => {
  it.effect.each([
    { name: "unset", variables: METRONOME_ACCOUNT },
    {
      name: "anything but true",
      variables: { ...METRONOME_ACCOUNT, [BILLING_ENVIRONMENT.METRONOME_ENABLED]: "false" },
    },
  ])("keeps Metronome off with its account configured while METRONOME_ENABLED is $name", (row) =>
    Effect.gen(function* () {
      assert.equal(yield* metronomeOver(row.variables), undefined);
    }),
  );

  it.effect("hands out the Metronome account once METRONOME_ENABLED is true", () =>
    Effect.gen(function* () {
      const metronome = yield* metronomeOver({
        ...METRONOME_ACCOUNT,
        [BILLING_ENVIRONMENT.METRONOME_ENABLED]: "TRUE",
      });

      assert.deepEqual(
        metronome && { ...metronome, apiToken: Redacted.value(metronome.apiToken) },
        {
          apiToken: "metronome-test-token",
          rateCardId: "rate-card-test",
          creditProductId: "credit-product-test",
        },
      );
    }),
  );
});
