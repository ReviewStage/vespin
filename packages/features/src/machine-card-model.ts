import { DEVICE_STANDING } from "./agent-wire.js";
import { DEVICE_PLATFORM_NAME } from "./device-platform.js";
import { MACHINE_STANDING_WORDS } from "./machines-settings-words.js";
import type { WorkspaceMachine } from "./workspace-wire.js";

export const MACHINE_CARD_WORDS = {
  DEFAULT: "This agent's default machine",
  COMMANDS: "Terminal commands",
  COMPUTER_USE: "Computer use",
  ON: "On",
  OFF: "Off",
  OPEN_SETTINGS: "Open in Settings",
  UNLISTED: "No longer one of the workspace's machines",
} as const;

export function machineOnlineWords(online: boolean): string {
  return MACHINE_STANDING_WORDS[online ? DEVICE_STANDING.ONLINE : DEVICE_STANDING.OFFLINE];
}

export function machineWhose(
  machine: Pick<WorkspaceMachine, "platform">,
  whose: {
    readonly isThis: boolean;
    readonly yours: boolean;
    readonly owner: string | undefined;
  },
): string {
  const kind = DEVICE_PLATFORM_NAME[machine.platform];

  if (whose.isThis) return `This ${kind}`;

  if (whose.yours) return `Your ${kind}`;

  return whose.owner === undefined ? kind : `${whose.owner}'s ${kind}`;
}

export function machineOwnerHeard(owner: string): string {
  return ` (${owner}'s)`;
}

export function openMachineOwnerWords(owner: string | undefined): string {
  return `Open ${owner ?? "owner"}'s page`;
}
