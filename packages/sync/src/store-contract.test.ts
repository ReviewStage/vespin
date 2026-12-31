import { Effect } from "effect";
import { expect, it } from "vitest";
import { memoryQueryEngine, memoryRowStore } from "./memory-row-store.js";
import {
  ENTITY_KIND,
  EVERY_SCOPE,
  INVALIDATION_SOURCE,
  type InvalidationEvent,
  type InvalidationScope,
  invalidates,
} from "./store-contract.js";
import { type ContractRows, storeContract } from "./testing/store-contract.js";

storeContract(
  "in memory",
  Effect.sync(() => {
    const store = memoryRowStore<ContractRows>();

    return { store, engine: memoryQueryEngine(store) };
  }),
);

it("invalidates a scope its event names, or every scope of the event's own kind", () => {
  const scope: InvalidationScope = { kind: ENTITY_KIND.TURN, scopeId: "a1:own" };

  const named: InvalidationEvent = {
    kind: ENTITY_KIND.TURN,
    scopes: new Set(["a1:own"]),
    keys: ["t1"],
    source: INVALIDATION_SOURCE.SYNC,
  };

  const every: InvalidationEvent = { ...named, scopes: EVERY_SCOPE };

  expect(invalidates(named, scope)).toBe(true);
  expect(invalidates(named, { ...scope, scopeId: "a2:own" })).toBe(false);
  expect(invalidates(every, { ...scope, scopeId: "a2:own" })).toBe(true);
  expect(invalidates(every, { ...scope, kind: ENTITY_KIND.MESSAGE })).toBe(false);
});
