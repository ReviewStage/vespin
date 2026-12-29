import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

export interface KeptShown {
  readonly now: () => boolean;
  readonly listen: (heard: () => void) => () => void;
}

interface KeptShownSignal extends KeptShown {
  readonly set: (shown: boolean) => void;
}

const PANE = "ui-kept-pane absolute inset-0 flex min-h-0 min-w-0 flex-col";

const HIDDEN = "-z-1 [content-visibility:hidden]";

const OUT_OF_REACH = "[hidden], [inert], [data-kept-hidden]";

const NOTHING = (): void => undefined;

const ALWAYS_SHOWN: KeptShown = { now: () => true, listen: () => NOTHING };

const KeptShownContext = createContext<KeptShown>(ALWAYS_SHOWN);

const KeptOnScreenContext = createContext<KeptShown>(ALWAYS_SHOWN);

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

export function useKeptOnScreen(): KeptShown {
  return useContext(KeptOnScreenContext);
}

export function useKeptShownNow(): boolean {
  const shown = useKeptShown();

  return useSyncExternalStore(shown.listen, shown.now, shown.now);
}

export function useKeptShownWhile(open: boolean): boolean {
  const shown = useKeptShown();

  const listen = useCallback(
    (heard: () => void) => (open ? shown.listen(heard) : NOTHING),
    [open, shown],
  );

  const now = useCallback(() => !open || shown.now(), [open, shown]);

  return useSyncExternalStore(listen, now, now);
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

interface KeptSignals {
  readonly holding: string | undefined;
  readonly onScreen: KeptShownSignal;
  readonly signal: KeptShownSignal;
}

function keptSignals(holding: string | undefined, shown: boolean, answering: boolean): KeptSignals {
  return {
    holding,
    onScreen: keptShownSignal(shown),
    signal: keptShownSignal(shown && answering),
  };
}

function useKeptSignals(
  holding: string | undefined,
  shown: boolean,
  answering: boolean,
): KeptSignals {
  const [standing, setStanding] = useState(() => keptSignals(holding, shown, answering));

  if (standing.holding === holding) return standing;
  const fresh = keptSignals(holding, shown, answering);
  setStanding(fresh);

  return fresh;
}

function PaneRoom({ shown, children }: { shown: boolean; children: ReactNode }): React.JSX.Element {
  return (
    <div
      className={shown ? PANE : `${PANE} ${HIDDEN}`}
      data-kept-hidden={shown ? undefined : ""}
      aria-hidden={shown ? undefined : true}
    >
      {children}
    </div>
  );
}

export function KeptPane({
  shown,
  answering = true,
  holding,
  children,
}: {
  shown: boolean;
  answering?: boolean | undefined;
  holding?: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const { onScreen, signal } = useKeptSignals(holding, shown, answering);
  useLayoutEffect(() => {
    onScreen.set(shown);
    signal.set(shown && answering);
  }, [onScreen, signal, shown, answering]);

  return (
    <KeptOnScreenContext value={onScreen}>
      <KeptShownContext value={signal}>
        <PaneRoom shown={shown}>{children}</PaneRoom>
      </KeptShownContext>
    </KeptOnScreenContext>
  );
}

function keptWithin(outer: KeptShown, own: KeptShown): KeptShown {
  return {
    now: () => outer.now() && own.now(),
    listen: (heard) => {
      const fromOuter = outer.listen(heard);
      const fromOwn = own.listen(heard);

      return () => {
        fromOuter();
        fromOwn();
      };
    },
  };
}

export function KeptShownWithin({
  shown,
  children,
}: {
  shown: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const outerShown = useKeptShown();
  const outerOnScreen = useKeptOnScreen();
  const [own] = useState(() => keptShownSignal(shown));
  const signal = useMemo(() => keptWithin(outerShown, own), [outerShown, own]);
  const onScreen = useMemo(() => keptWithin(outerOnScreen, own), [outerOnScreen, own]);
  useLayoutEffect(() => own.set(shown), [own, shown]);

  return (
    <KeptOnScreenContext value={onScreen}>
      <KeptShownContext value={signal}>{children}</KeptShownContext>
    </KeptOnScreenContext>
  );
}

export function KeptPaneWithin({
  shown,
  children,
}: {
  shown: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <KeptShownWithin shown={shown}>
      <PaneRoom shown={shown}>{children}</PaneRoom>
    </KeptShownWithin>
  );
}
