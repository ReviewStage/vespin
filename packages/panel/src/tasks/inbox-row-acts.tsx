import type { LaterThread } from "@repo/features/later-model";
import type { RefObject } from "react";
import { useSteadyDoor } from "../steady-door.js";
import type { InboxResolver } from "./inbox-close.js";
import type { InboxLaterDoors } from "./inbox-item-actions.js";
import { useInboxLatering } from "./inbox-remind.js";
import type { InboxListMark } from "./inbox-selection.js";
import type { ItemLaters } from "./message-later.js";

interface InboxListDoors {
  readonly onMark?: InboxListMark | undefined;
  readonly onResolve?: InboxResolver | undefined;
  readonly laters?: ItemLaters | undefined;
}

interface InboxRowDoors {
  readonly onMark: InboxListMark | undefined;
  readonly onResolve: InboxResolver | undefined;
  readonly later: InboxLaterDoors | undefined;
}

interface InboxRowActs {
  readonly row: InboxRowDoors;
  readonly onPick: (item: LaterThread, onAt?: (at: number) => void) => void;
  readonly layers: React.ReactNode;
}

export function useInboxRowActs({
  doors,
  room,
  rowOf,
  chosen,
  shown,
}: {
  doors: InboxListDoors;
  room: RefObject<HTMLElement | null>;
  rowOf: (itemId: string) => HTMLElement | undefined;
  chosen: LaterThread | undefined;
  shown: boolean;
}): InboxRowActs {
  const { onMark, onResolve, laters } = doors;
  const mark = useSteadyDoor(onMark);
  const resolve = useSteadyDoor(onResolve);
  const latering = useInboxLatering({ room, rowOf, chosen, active: shown, laters });
  const pickLater = useSteadyDoor(latering.onPick);

  return {
    row: {
      onMark: mark,
      onResolve: resolve,
      later: laters === undefined ? undefined : { laters, onPick: pickLater },
    },
    onPick: latering.onPick,
    layers: latering.popover,
  };
}
