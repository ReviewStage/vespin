import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { INVALIDATION_SOURCE, type InvalidationEvent, invalidationBus } from "./index.js";

const MESSAGE = {};
const AGENT = {};

it.each(Object.values(INVALIDATION_SOURCE))(
  "a %s event reaches the listeners of its kind and scopes, and of any scope when it names all",
  (source) => {
    const bus = invalidationBus();
    const heard: [string, InvalidationEvent][] = [];

    const listens = (
      name: string,
      kind: InvalidationEvent["kind"],
      ...scopeIds: readonly string[]
    ) =>
      bus.subscribe(
        scopeIds.map((scopeId) => ({ kind, scopeId })),
        (event) => heard.push([name, event]),
      );

    listens("one", MESSAGE, "chat:1");
    const stop = listens("both", MESSAGE, "chat:1", "chat:2");
    listens("agent", AGENT, "chat:1");
    listens("none", MESSAGE);

    const second = { kind: MESSAGE, scopes: new Set(["chat:2"]), keys: ["m"], source };
    bus.emit(second);
    assert.deepEqual(heard.splice(0), [["both", second]]);

    const every = { kind: MESSAGE, scopes: "all", keys: [], source } as const;
    bus.emit(every);
    assert.deepEqual(heard.splice(0), [
      ["one", every],
      ["both", every],
    ]);

    stop();
    bus.emit(second);
    assert.deepEqual(heard, []);
  },
);
