import { Effect } from "effect";
import { memoryQueryEngine, memoryRowStore } from "./memory-row-store.js";
import { type ContractRows, storeContract } from "./testing/store-contract.js";

storeContract(
  "in memory",
  Effect.sync(() => {
    const store = memoryRowStore<ContractRows>();

    return { store, engine: memoryQueryEngine(store) };
  }),
);
