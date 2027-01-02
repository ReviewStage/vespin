import { machineName } from "@repo/features/machine-name";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import type { ReactNode } from "react";
import { useThisMac } from "../machine-name.js";
import { linkChip } from "./mention-chip.js";
import { useMentionDoors } from "./task-mentions-context.js";

export interface NamedMachine {
  readonly id: string;
  readonly name: string;
}

export function OnMachine({ machine }: { machine: NamedMachine }): ReactNode {
  const thisMac = useThisMac();
  const doors = useMentionDoors();
  const words = machineName({ deviceId: machine.id, name: machine.name }, [], thisMac);

  const link = encodeMention({ kind: MENTION_KIND.MACHINE, machineId: machine.id }, doors.place);

  return linkChip(link, words, doors);
}
