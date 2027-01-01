import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import {
  EVERY_SCOPE,
  INVALIDATION_SOURCE,
  type InvalidationEvent,
  invalidationBus,
} from "./index.js";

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

it("a listener that subscribes anew as it hears an event waits for the next, and one let go meanwhile hears nothing", () => {
  const bus = invalidationBus();
  const scopes = [{ kind: MESSAGE, scopeId: "chat:1" }];
  const heard = { anew: 0, letGo: 0 };
  let stopAnew = () => {};
  let stopOther = () => {};

  const subscribesAnew = () => {
    heard.anew += 1;
    assert.ok(heard.anew <= 2, "the new subscription hears the event it was made in");
    stopAnew();
    stopOther();
    stopAnew = bus.subscribe(scopes, subscribesAnew);
  };

  stopAnew = bus.subscribe(scopes, subscribesAnew);
  stopOther = bus.subscribe(scopes, () => {
    heard.letGo += 1;
  });

  const event = {
    kind: MESSAGE,
    scopes: EVERY_SCOPE,
    keys: [],
    source: INVALIDATION_SOURCE.SYNC,
  } as const;

  bus.emit(event);
  assert.deepEqual(heard, { anew: 1, letGo: 0 });

  bus.emit(event);
  assert.deepEqual(heard, { anew: 2, letGo: 0 });
});

it("a listener that throws is reported with its event, and the listeners after it still hear the event", () => {
  const reported: [unknown, InvalidationEvent][] = [];
  const bus = invalidationBus({ onError: (cause, event) => reported.push([cause, event]) });
  const scopes = [{ kind: MESSAGE, scopeId: "chat:1" }];
  const failure = new Error("the listener failed");
  const heard: InvalidationEvent[] = [];

  bus.subscribe(scopes, () => {
    throw failure;
  });
  bus.subscribe(scopes, (event) => heard.push(event));

  const event = {
    kind: MESSAGE,
    scopes: EVERY_SCOPE,
    keys: ["m"],
    source: INVALIDATION_SOURCE.SYNC,
  } as const;

  assert.doesNotThrow(() => bus.emit(event));
  assert.deepEqual(heard, [event]);
  assert.equal(reported.length, 1);
  assert.equal(reported[0]?.[0], failure);
  assert.equal(reported[0]?.[1], event);
});
