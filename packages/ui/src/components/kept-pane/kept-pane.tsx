import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from "react";

export interface KeptShown {
  readonly now: () => boolean;
  readonly listen: (heard: () => void) => () => void;
}

interface KeptShownSignal extends KeptShown {
  readonly set: (shown: boolean) => void;
}

const PANE = "ui-kept-pane absolute inset-0 flex min-h-0 min-w-0 flex-col";

const HIDDEN = "-z-1 [content-visibility:hidden]";

const OUT_OF_REACH = "[inert], [data-kept-hidden]";

const NOTHING = (): void => undefined;

const ALWAYS_SHOWN: KeptShown = { now: () => true, listen: () => NOTHING };

const KeptShownContext = createContext<KeptShown>(ALWAYS_SHOWN);

function keptShownSignal(initial: boolean): KeptShownSignal {
  let shown = initial;
  const hearers = new Set<() => void>();

  return {
    now: () => shown,
    listen: (heard) => {
      hearers.add(heard);

      return () => hearers.delete(heard);
    },
    set: (next) => {
      if (next === shown) return;
      shown = next;

      for (const heard of [...hearers]) heard();
    },
  };
}

export function withinReach(element: Element): boolean {
  return element.closest(OUT_OF_REACH) === null;
}

export function useKeptShown(): KeptShown {
  return useContext(KeptShownContext);
}

export function whileKeptShown(
  shown: KeptShown,
  start: () => (() => void) | undefined,
): () => void {
  let stop: (() => void) | undefined;

  const heard = () => {
    if (shown.now()) {
      stop ??= start() ?? NOTHING;

      return;
    }

    stop?.();
    stop = undefined;
  };

  heard();
  const unlisten = shown.listen(heard);

  return () => {
    unlisten();
    stop?.();
    stop = undefined;
  };
}

export function KeptPane({
  shown,
  children,
}: {
  shown: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const [signal] = useState(() => keptShownSignal(shown));
  useLayoutEffect(() => signal.set(shown), [signal, shown]);

  return (
    <KeptShownContext value={signal}>
      <div
        className={shown ? PANE : `${PANE} ${HIDDEN}`}
        data-kept-hidden={shown ? undefined : ""}
        aria-hidden={shown ? undefined : true}
      >
        {children}
      </div>
    </KeptShownContext>
  );
}
