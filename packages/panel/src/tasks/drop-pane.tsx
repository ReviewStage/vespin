import { DropOverlay, type DropTargetHandlers, useDropTarget, withinReach } from "@repo/ui";
import { type Store, useCreateStore, useSelector } from "@tanstack/react-store";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useLayoutEffect,
  useMemo,
} from "react";
import { DROPPED_KINDS, type HandedDrop, handedOf, useHandedDrops } from "./handed-drops.js";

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

type Takers = readonly { readonly to: DropTake }[];

export interface PaneDrop {
  readonly over: boolean;
  readonly takers: Store<Takers>;
  readonly take: DropTake;
  readonly target: DropTargetHandlers;
  readonly setter: TakeSetter;
}

function hasTaker(takers: Takers): boolean {
  return takers.length > 0;
}

export function usePaneDrop(): PaneDrop {
  const takers = useCreateStore<Takers>([]);

  const setter = useMemo<TakeSetter>(
    () => (to) => {
      const taker = { to };
      takers.setState((standing) => [...standing, taker]);

      return () => takers.setState((standing) => standing.filter((other) => other !== taker));
    },
    [takers],
  );

  const take: DropTake = (handed) => takers.state.at(-1)?.to(handed) ?? false;

  const drop = useDropTarget((dropped) => void take(handedOf(dropped)), {
    takes: DROPPED_KINDS,
    open: () => hasTaker(takers.state),
  });

  return { over: drop.over, takers, take, target: drop.target, setter };
}

export function PaneHandedDrops({
  to,
  pane,
  reach,
}: {
  to: string;
  pane: PaneDrop;
  reach: RefObject<HTMLElement | null>;
}): null {
  const open = useSelector(pane.takers, hasTaker);

  useHandedDrops(
    to,
    (drop) => reach.current !== null && withinReach(reach.current) && pane.take(drop),
    open,
  );

  return null;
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
