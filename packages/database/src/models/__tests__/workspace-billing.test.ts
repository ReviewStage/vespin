import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openWorkspace } from "../../testing/index.js";
import {
  recordStripeCustomer,
  setStripeCustomerBlocked,
  workspaceBilling,
  workspaceBillingOfStripeCustomer,
  workspaceBillings,
} from "../workspace-billing.js";

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

it.layer(getTestDB())("workspace billing", (it) => {
  it.effect("records a workspace's first Stripe customer, and replaces it with a later one", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const acme = yield* openWorkspace(owner);
      const [first, second] = [`cus_${randomUUID()}`, `cus_${randomUUID()}`];

      assert.equal(Option.isNone(yield* workspaceBilling(acme)), true);

      for (const stripeCustomerId of [first, second]) {
        yield* recordStripeCustomer(acme, stripeCustomerId);

        assert.deepEqual(
          yield* workspaceBilling(acme),
          Option.some({ organizationId: acme, stripeCustomerId, blockedAt: null }),
        );
      }
    }),
  );

  it.effect("answers only the workspaces a read names", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const [acme, globex] = [yield* openWorkspace(owner), yield* openWorkspace(owner)];
      const acmeStripe = `cus_${randomUUID()}`;
      yield* recordStripeCustomer(acme, acmeStripe);
      yield* recordStripeCustomer(globex, `cus_${randomUUID()}`);

      const read = yield* workspaceBillings([acme]);

      assert.deepEqual([...read.keys()], [acme]);
      assert.equal(read.get(acme)?.stripeCustomerId, acmeStripe);
    }),
  );

  it.effect("blocks and unblocks only the workspace whose Stripe customer it is", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const [acme, globex] = [yield* openWorkspace(owner), yield* openWorkspace(owner)];
      const [acmeStripe, globexStripe] = [`cus_${randomUUID()}`, `cus_${randomUUID()}`];

      for (const [workspace, stripe] of [
        [acme, acmeStripe],
        [globex, globexStripe],
      ] as const) {
        yield* recordStripeCustomer(workspace, stripe);
      }

      const blockedAt = new Date("2026-12-09T00:00:00Z");

      assert.equal(yield* setStripeCustomerBlocked(acmeStripe, blockedAt), true);
      assert.equal(yield* setStripeCustomerBlocked(`cus_${randomUUID()}`, blockedAt), false);

      const blocked = yield* workspaceBillings([acme, globex]);

      assert.deepEqual(blocked.get(acme)?.blockedAt, blockedAt);
      assert.equal(blocked.get(globex)?.blockedAt, null);
      assert.deepEqual(
        Option.map(
          yield* workspaceBillingOfStripeCustomer(globexStripe),
          (row) => row.organizationId,
        ),
        Option.some(globex),
      );

      yield* setStripeCustomerBlocked(acmeStripe, null);

      assert.equal((yield* workspaceBillings([acme])).get(acme)?.blockedAt, null);
    }),
  );
});
