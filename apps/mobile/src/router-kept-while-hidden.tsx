import {
  type RouterRegistryEntry,
  type RouterRegistrySetters,
  RouterRegistrySettersContext,
} from "expo-router/build/global-state/routerRegistry";
import { type ReactNode, use, useLayoutEffect, useState } from "react";

type Keeper = {
  readonly setters: RouterRegistrySetters;
  readonly hide: (hidden: boolean) => void;
  readonly release: () => void;
};

function keeperOf(setters: RouterRegistrySetters, hiddenAtMount: boolean): Keeper {
  const leaving = new Map<string, RouterRegistryEntry>();
  const held = new Map<string, RouterRegistryEntry>();
  let hidden = hiddenAtMount;

  function settle(stateKey: string): void {
    const entry = leaving.get(stateKey);

    if (entry === undefined) return;
    leaving.delete(stateKey);

    if (hidden) held.set(stateKey, entry);
    else setters.unregister(stateKey, entry);
  }

  return {
    setters: {
      register(stateKey, entry) {
        leaving.delete(stateKey);
        held.delete(stateKey);
        setters.register(stateKey, entry);
      },
      unregister(stateKey, entry) {
        leaving.set(stateKey, entry);
        queueMicrotask(() => settle(stateKey));
      },
    },
    hide(now) {
      hidden = now;
    },
    release() {
      hidden = false;

      for (const [stateKey, entry] of held) setters.unregister(stateKey, entry);
      held.clear();
    },
  };
}

export function RouterKeptWhileHidden({
  hidden,
  children,
}: {
  readonly hidden: boolean;
  readonly children: ReactNode;
}) {
  const setters = use(RouterRegistrySettersContext);
  const [keeper] = useState(() => (setters === undefined ? undefined : keeperOf(setters, hidden)));

  useLayoutEffect(() => keeper?.hide(hidden), [keeper, hidden]);

  useLayoutEffect(() => () => keeper?.release(), [keeper]);

  return (
    <RouterRegistrySettersContext value={keeper?.setters ?? setters}>
      {children}
    </RouterRegistrySettersContext>
  );
}
