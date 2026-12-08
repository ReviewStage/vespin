import { useLayoutEffect, useState } from "react";

type Heard<Value> = (value: Value) => void;

interface Hearing {
  readonly unsubscribe: () => void;
}

export interface HeldSource<Value> {
  readonly get: () => Value;
  readonly subscribe: (heard: Heard<Value>) => Hearing;
}

class HeldStore<Value> implements HeldSource<Value> {
  readonly #heard = new Set<Heard<Value>>();
  #value: Value;

  constructor(value: Value) {
    this.#value = value;
  }

  readonly get = (): Value => this.#value;

  readonly subscribe = (heard: Heard<Value>): Hearing => {
    this.#heard.add(heard);

    return { unsubscribe: () => this.#heard.delete(heard) };
  };

  hold(value: Value): void {
    this.#value = value;
  }

  tell(): void {
    for (const heard of this.#heard) heard(this.#value);
  }
}

export function stillSource<Value>(value: Value): HeldSource<Value> {
  return { get: () => value, subscribe: () => ({ unsubscribe: () => undefined }) };
}

export function useHeldStore<Value>(value: Value): HeldSource<Value> {
  const [store] = useState(() => new HeldStore(value));

  store.hold(value);

  useLayoutEffect(() => {
    store.hold(value);
    store.tell();
  }, [store, value]);

  return store;
}
