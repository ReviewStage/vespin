import type { HostDoneAnswerView } from "./agent-view.js";
import { DEVICE_PLATFORM } from "./device-agent-wire.js";
import type { AllowedAppLook, MachineCommandMode } from "./machine-command-wire.js";
import type { MachineLine } from "./machine-live.js";
import { MACHINE_SETTINGS_WORDS } from "./machines-settings-words.js";

export interface AllowedApp {
  readonly bundleId: string;
  readonly name: string;
  readonly iconPng?: string | undefined;
}

export interface MachinePermissions {
  readonly commandMode: MachineCommandMode;
  readonly computerUse: boolean | undefined;
  readonly allowedApps: readonly string[];
}

const NO_APPS: readonly string[] = [];

export function machinePermissions(machine: MachineLine): MachinePermissions | undefined {
  const { settings } = machine;

  if (settings === undefined) return undefined;
  const onMac = (machine.platform ?? DEVICE_PLATFORM.DARWIN) === DEVICE_PLATFORM.DARWIN;
  const computerUse = onMac ? settings.computerUse !== false : undefined;

  return {
    commandMode: settings.commandMode,
    computerUse,
    allowedApps: computerUse === true ? settings.alwaysAllowedApps : NO_APPS,
  };
}

export function machineRunsAgents(machine: MachineLine): boolean {
  return machine.agentsPaused !== true;
}

export function allowedAppsDrawn(
  apps: readonly string[],
  looks: readonly AllowedAppLook[],
): readonly AllowedApp[] {
  return apps.map((bundleId) => {
    const look = looks.find((each) => each.app === bundleId);

    return look === undefined
      ? { bundleId, name: bundleId }
      : { bundleId, name: look.name, iconPng: look.iconPng };
  });
}

export function machineChangeRefused(answer: HostDoneAnswerView): string | undefined {
  return "failure" in answer ? MACHINE_SETTINGS_WORDS.CHANGE_FAILED : undefined;
}
