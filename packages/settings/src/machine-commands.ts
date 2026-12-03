import {
  MACHINE_COMMAND_MODE,
  type MachineCommandMode,
  machineCommandModeSchema,
} from "@repo/features/machine-command-wire";
import type { UnparsedWireValue } from "@repo/wire";
import { Schema } from "effect";

export const MACHINE_COMMANDS_LABEL = "Let agents run commands on this Mac";

export const MACHINE_COMMAND_MODE_LABEL = {
  [MACHINE_COMMAND_MODE.NEVER]: "Never",
  [MACHINE_COMMAND_MODE.ASK]: "Ask every time",
  [MACHINE_COMMAND_MODE.ALWAYS]: "Always allow",
} as const satisfies Record<MachineCommandMode, string>;

const readsMachineCommandMode = Schema.is(machineCommandModeSchema);

export function isMachineCommandMode(value: UnparsedWireValue): value is MachineCommandMode {
  return readsMachineCommandMode(value);
}
