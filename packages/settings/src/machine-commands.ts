import { MACHINE_COMMAND_MODE, type MachineCommandMode } from "@repo/features/machine-command-wire";

export const MACHINE_COMMANDS_LABEL = "Let agents run commands on this Mac";

export const MACHINE_COMMAND_MODE_LABEL = {
  [MACHINE_COMMAND_MODE.NEVER]: "Never",
  [MACHINE_COMMAND_MODE.ASK]: "Ask every time",
  [MACHINE_COMMAND_MODE.ALWAYS]: "Always allow",
} as const satisfies Record<MachineCommandMode, string>;
