import {
  MACHINE_COMMAND_MODE,
  MACHINE_COMMAND_MODE_LIST,
  type MachineCommandMode,
} from "@repo/features/machine-command-wire";
import type { SettingOption } from "./schema-types.js";

export const MACHINE_COMMANDS_LABEL = "Let agents run commands on this Mac";

export const MACHINE_COMMAND_MODE_LABEL = {
  [MACHINE_COMMAND_MODE.NEVER]: "Never",
  [MACHINE_COMMAND_MODE.ASK]: "Ask every time",
  [MACHINE_COMMAND_MODE.ALWAYS]: "Always allow",
} as const satisfies Record<MachineCommandMode, string>;

export const MACHINE_COMMAND_MODE_OPTIONS: readonly SettingOption[] = MACHINE_COMMAND_MODE_LIST.map(
  (value) => ({ value, label: MACHINE_COMMAND_MODE_LABEL[value] }),
);
