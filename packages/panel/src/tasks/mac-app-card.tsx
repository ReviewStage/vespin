import { signedInAccountId } from "@repo/credentials/snapshot";
import { computerAppNamed } from "@repo/features/agent-parts";
import type { CallMachine } from "@repo/features/tool-call-model";
import { heldValue } from "@repo/host/held-read";
import { machinesQuery, useRead } from "@repo/host/react";
import { MacAppCard } from "@repo/ui";
import { PICTURE_STATE } from "@repo/ui/picture-read";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { useComputerApps, useKeptPicture } from "./agent-pictures.js";
import { useAllowedAppIcon, useAskedAppIcon, useMacAppIcon } from "./mac-apps.js";
import { OnMachine } from "./on-machine.js";
import { useWorkspaceMachines } from "./workspace-machines.js";

type CardMachine = Pick<CallMachine, "id" | "name">;

function useAlwaysAllowed(
  machineId: string | undefined,
  spellings: readonly (string | undefined)[],
): boolean | undefined {
  const accountId = signedInAccountId(useAppStateSlice(selectAccount));

  const machines = heldValue(
    useRead(machinesQuery(machineId === undefined ? undefined : accountId)),
  );

  const settings = machines?.find((machine) => machine.id === machineId)?.settings;

  if (settings === undefined) return undefined;

  return spellings.some(
    (spelled) => spelled !== undefined && settings.alwaysAllowedApps.includes(spelled),
  );
}

export function useMacAppIconAddress(app: string, kept: string | undefined): string | undefined {
  const onMac = useMacAppIcon(app);
  const posted = useAllowedAppIcon(app);
  const own = onMac ?? posted;
  const keptState = useKeptPicture(own === undefined ? kept : undefined);
  const keptUrl = keptState.kind === PICTURE_STATE.READY ? keptState.url : undefined;
  const asked = useAskedAppIcon(app, own === undefined && kept === undefined);

  return own ?? keptUrl ?? asked;
}

export function MacAppChipCard({
  name,
  bundleId,
  iconSrc,
  machine,
  inUse = false,
}: {
  name: string;
  bundleId: string | undefined;
  iconSrc: string | undefined;
  machine: CardMachine | undefined;
  inUse?: boolean | undefined;
}): React.JSX.Element {
  const alwaysAllowed = useAlwaysAllowed(machine?.id, [bundleId, name]);

  return (
    <MacAppCard
      name={name}
      bundleId={bundleId}
      iconSrc={iconSrc}
      inUse={inUse}
      machine={machine === undefined ? undefined : <OnMachine machine={machine} />}
      alwaysAllowed={alwaysAllowed}
    />
  );
}

export function MacAppMentionCard({
  app,
  machineId,
  name,
  wordsWorkspaceId,
}: {
  app: string;
  machineId: string | undefined;
  name: string;
  wordsWorkspaceId: string | undefined;
}): React.JSX.Element {
  const apps = useComputerApps();
  const used = computerAppNamed(apps, app, machineId) ?? computerAppNamed(apps, app);
  const iconSrc = useMacAppIconAddress(app, used?.icon);
  const listed = useWorkspaceMachines(wordsWorkspaceId, machineId !== undefined).machines;
  const onMachine = used?.machine?.id === machineId ? used?.machine : undefined;
  const machineName = onMachine?.name ?? listed.find((each) => each.id === machineId)?.name;

  const placed = machineName === undefined ? undefined : ` on ${machineName}`;

  const own = placed !== undefined && name.endsWith(placed) ? name.slice(0, -placed.length) : name;

  return (
    <MacAppChipCard
      name={used?.name ?? own}
      bundleId={used?.bundleId ?? (app === own ? undefined : app)}
      iconSrc={iconSrc}
      machine={
        machineId === undefined || machineName === undefined
          ? undefined
          : { id: machineId, name: machineName }
      }
    />
  );
}
