import { DEVICE_STANDING } from "@repo/features/agent-wire";
import { DEVICE_PLATFORM, type DevicePlatform } from "@repo/features/device-agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { commandMachines, type MachineLine } from "@repo/features/machine-live";
import { listedMachineOf, machineName } from "@repo/features/machine-name";
import {
  type MachinePermissions,
  machinePermissions,
  machineRunsAgents,
} from "@repo/features/machine-permissions";
import {
  type HostStanding,
  hostStanding,
  nextCallInLapse,
} from "@repo/features/machines-settings-words";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, type HeldStanding, heldValue } from "@repo/host/held-read";
import { useMinute } from "@repo/ui-native";
import { useCallback, useEffect, useState } from "react";
import { useHostActs } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";
import { useHeld } from "./host/use-held.js";

export interface YourMachine {
  readonly id: string;
  readonly label: string;
  readonly platform: DevicePlatform;
  readonly standing: HostStanding;
  readonly host: boolean;
  readonly away: boolean;
  readonly runsAgents: boolean | undefined;
  readonly permissions: MachinePermissions | undefined;
}

export interface YourMachines {
  readonly listed: readonly YourMachine[] | undefined;
  readonly installScriptUrl: string | undefined;
  readonly settled: boolean;
  readonly hostsStanding: HeldStanding;
  readonly machinesStanding: HeldStanding;
  readonly runsCommands: readonly MachineLine[];
}

const NO_MACHINES: readonly MachineLine[] = [];

export function useYourMachines(accountId: string): YourMachines {
  const acts = useHostActs();
  useLiveFollow(accountId, () => acts[ACT_KIND.HOSTS_FOLLOW]());
  useLiveFollow(accountId, () => acts[ACT_KIND.MACHINES_FOLLOW]());

  const hostsRead = useHeld(
    useCallback((state: AppStateSnapshot) => state[LIVE_READ.HOSTS][accountId], [accountId]),
  );

  const machinesRead = useHeld(
    useCallback((state: AppStateSnapshot) => state[LIVE_READ.MACHINES][accountId], [accountId]),
  );

  const read = heldValue(hostsRead);
  const hosts = read?.hosts;
  const machines = heldValue(machinesRead) ?? NO_MACHINES;
  const runsCommands = commandMachines(machines);

  const [lapsed, setLapsed] = useState(0);
  const now = Math.max(useMinute(), lapsed);
  const lapse = hosts === undefined ? undefined : nextCallInLapse(hosts, now);
  useEffect(() => {
    if (lapse === undefined) return;
    const wait = setTimeout(() => setLapsed(lapse), Math.max(0, lapse - Date.now()));

    return () => clearTimeout(wait);
  }, [lapse]);

  const commandOnly = runsCommands.filter((machine) => !machine.host);
  const named = [...(hosts ?? []), ...commandOnly].map(listedMachineOf);

  const listed =
    hosts &&
    [
      ...hosts.map((host) => {
        const line = machines.find((machine) => machine.id === host.id);
        const platform = host.platform ?? DEVICE_PLATFORM.LINUX;

        return {
          id: host.id,
          label: machineName(listedMachineOf(host), named, undefined),
          platform,
          standing: hostStanding(host, now),
          host: true,
          away: host.away === true,
          runsAgents: line && machineRunsAgents(line),
          permissions: line && machinePermissions({ ...line, platform }),
        };
      }),
      ...commandOnly.map((machine) => ({
        id: machine.id,
        label: machineName(listedMachineOf(machine), named, undefined),
        platform: machine.platform ?? DEVICE_PLATFORM.DARWIN,
        standing: machine.listening ? DEVICE_STANDING.ONLINE : DEVICE_STANDING.OFFLINE,
        host: false,
        away: !machine.listening,
        runsAgents: undefined,
        permissions: machinePermissions(machine),
      })),
    ].sort((one, other) => one.label.localeCompare(other.label));

  return {
    listed,
    installScriptUrl: read?.installScriptUrl,
    settled:
      hostsRead.standing === HELD_STANDING.NEVER_FAILED ||
      (hosts !== undefined && machinesRead.standing !== HELD_STANDING.NEVER),
    hostsStanding: hostsRead.standing,
    machinesStanding: machinesRead.standing,
    runsCommands,
  };
}
