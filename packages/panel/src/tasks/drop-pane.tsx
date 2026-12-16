import {
  DROP_PAYLOAD,
  DropOverlay,
  type Dropped,
  type DropTargetHandlers,
  useDropTarget,
} from "@repo/ui";
import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import type { HandedDrop } from "./handed-drops.js";

const DROP_TO_UPLOAD = "Drop to upload";

const DROPPED_KINDS = [DROP_PAYLOAD.FILES, DROP_PAYLOAD.LINK, DROP_PAYLOAD.TEXT];

export type DropTake = (drop: HandedDrop) => boolean;

type TakeSetter = (take: DropTake) => () => void;

const PaneTakeSetter = createContext<TakeSetter | undefined>(undefined);

function handedOf(dropped: Dropped): HandedDrop {
  if (dropped.kind === DROP_PAYLOAD.FILES) return { files: dropped.files, words: undefined };

  const words = dropped.kind === DROP_PAYLOAD.LINK ? dropped.link : dropped.text.trim();

  return { files: [], words: words === "" ? undefined : words };
}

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

  return { over: drop.over, target: drop.target, setter };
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
      <PaneTakeSetter value={pane.setter}>{children}</PaneTakeSetter>
      <DropOverlay over={pane.over} title={DROP_TO_UPLOAD} />
    </>
  );
}
