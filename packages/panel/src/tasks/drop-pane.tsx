import { DropOverlay, type DropTargetHandlers, useDropTarget } from "@repo/ui";
import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { DROPPED_KINDS, type HandedDrop, handedOf } from "./handed-drops.js";

const DROP_TO_UPLOAD = "Drop to upload";

export type DropTake = (drop: HandedDrop) => boolean;

type TakeSetter = (take: DropTake) => () => void;

const PaneTakeSetter = createContext<TakeSetter | undefined>(undefined);

export function useTakesPaneDrops(take: DropTake | undefined, joins: boolean): boolean {
  const scope = useContext(PaneTakeSetter);
  const set = joins ? scope : undefined;
  useLayoutEffect(
    () => (set === undefined || take === undefined ? undefined : set(take)),
    [set, take],
  );

  return set !== undefined;
}

export interface PaneDrop {
  readonly over: boolean;
  readonly open: boolean;
  readonly take: DropTake;
  readonly target: DropTargetHandlers;
  readonly setter: TakeSetter;
}

export function usePaneDrop(): PaneDrop {
  const [takers, setTakers] = useState<readonly { readonly to: DropTake }[]>([]);
  const take = takers.at(-1);

  const setter = useMemo<TakeSetter>(
    () => (to) => {
      const taker = { to };
      setTakers((standing) => [...standing, taker]);

      return () => setTakers((standing) => standing.filter((other) => other !== taker));
    },
    [],
  );

  const drop = useDropTarget((dropped) => void take?.to(handedOf(dropped)), {
    takes: DROPPED_KINDS,
    open: take !== undefined,
  });

  return {
    over: drop.over,
    open: take !== undefined,
    take: (handed) => take?.to(handed) ?? false,
    target: drop.target,
    setter,
  };
}

export function PaneTakers({
  pane,
  children,
}: {
  pane: PaneDrop;
  children: ReactNode;
}): React.JSX.Element {
  return <PaneTakeSetter value={pane.setter}>{children}</PaneTakeSetter>;
}

export function PaneDropOverlay({ pane }: { pane: PaneDrop }): React.JSX.Element {
  return <DropOverlay over={pane.over} title={DROP_TO_UPLOAD} />;
}

export function PaneDropScope({
  pane,
  children,
}: {
  pane: PaneDrop;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <>
      <PaneTakers pane={pane}>{children}</PaneTakers>
      <PaneDropOverlay pane={pane} />
    </>
  );
}
