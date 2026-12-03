import type { InboxFields } from "@repo/features/inbox-digest";
import type { RefObject } from "react";
import { useSteadyDoor } from "../steady-door.js";
import type { InboxResolver } from "./inbox-close.js";
import { type InboxReminder, useInboxReminding } from "./inbox-remind.js";
import type { InboxListMark } from "./inbox-selection.js";

interface InboxListDoors {
  readonly onMark?: InboxListMark | undefined;
  readonly onResolve?: InboxResolver | undefined;
  readonly onRemind?: InboxReminder | undefined;
}

interface InboxRowDoors {
  readonly onMark: InboxListMark | undefined;
  readonly onResolve: InboxResolver | undefined;
  readonly onRemind: InboxReminder | undefined;
  readonly onPickRemind: ((item: InboxFields) => void) | undefined;
}

interface InboxRowActs {
  readonly row: InboxRowDoors;
  readonly onPick: (item: InboxFields, onAt?: (at: number) => void) => void;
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
  chosen: InboxFields | undefined;
  shown: boolean;
}): InboxRowActs {
  const { onMark, onResolve, onRemind } = doors;
  const mark = useSteadyDoor(onMark);
  const resolve = useSteadyDoor(onResolve);
  const remind = useSteadyDoor(onRemind);
  const reminding = useInboxReminding({ room, rowOf, chosen, active: shown, onRemind });
  const pickRemind = useSteadyDoor(reminding.onPick);

  return {
    row: {
      onMark: mark,
      onResolve: resolve,
      onRemind: remind,
      onPickRemind: onRemind === undefined ? undefined : pickRemind,
    },
    onPick: reminding.onPick,
    layers: reminding.popover,
  };
}
