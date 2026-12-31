import { Effect } from "effect";
import { expectTypeOf, it } from "vitest";
import { memoryQueryEngine, memoryRowStore } from "./memory-row-store.js";
import type { ENTITY_KIND, RowStore } from "./store-contract.js";
import { type ContractRows, contractWordsOf, storeContract } from "./testing/store-contract.js";

storeContract(
  "in memory",
  Effect.sync(() => {
    const store = memoryRowStore<ContractRows>();

    return { store, engine: memoryQueryEngine(store, contractWordsOf) };
  }),
);

it("replaces whole scopes of turns and messages only, whose rows leave a scope as they are deleted", () => {
  type Replaced = Parameters<RowStore<ContractRows, never>["replaceScope"]>[0]["scope"]["kind"];

  expectTypeOf<Replaced>().toEqualTypeOf<typeof ENTITY_KIND.TURN | typeof ENTITY_KIND.MESSAGE>();
});
