import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  COMPUTER_PERMISSION,
  type ComputerPermission,
  computerPermissionsNamed,
} from "@repo/features/machine-command-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  type CallMachine,
  callMachineOf,
  computerPermissionsMissing,
  machineCommandMachineId,
} from "@repo/features/tool-call-model";
import { ACT_KIND } from "@repo/host/acts";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { HOST_CAPABILITY } from "@repo/settings";
import { type GuidedPermission, MAC_PERMISSION } from "@repo/settings/mac-permissions";
import { ErrorState } from "@repo/ui";
import { ACTOR_KIND, type Actor, actorName } from "@repo/ui/actor-model";
import { UNREPORTED } from "@repo/ui/reported-failure";
import type { UnparsedWireValue } from "@repo/wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { actFailureWords, askAct } from "../act.js";
import { useHeld, workspaceToolsQuery } from "../live-reads.js";
import { appStateQuery, selectCapability, selectMachineCommandDevice } from "../use-app-state.js";
import { OnMachine, useMacOwner } from "./transcript-blocks.js";

const OPEN_SYSTEM_SETTINGS = "Open System Settings";

const GUIDED_OF = {
  [COMPUTER_PERMISSION.SCREEN_RECORDING]: MAC_PERMISSION.SCREEN_RECORDING,
  [COMPUTER_PERMISSION.ACCESSIBILITY]: MAC_PERMISSION.ACCESSIBILITY,
} as const satisfies Record<ComputerPermission, GuidedPermission>;

const REOPEN = `Once Screen Recording is on, quit and reopen ${PRODUCT_NAME} for it to take effect.`;

function noteWords(
  names: string,
  thatMac: boolean,
  machine: CallMachine | undefined,
  owner: Actor | undefined,
): ReactNode {
  if (thatMac) return `${PRODUCT_NAME} needs ${names} to use apps on this Mac.`;
  const turnOn = `Open ${PRODUCT_NAME} on that Mac to allow Computer use.`;

  if (machine !== undefined) {
    return (
      <>
        {PRODUCT_NAME} on <OnMachine machine={machine} /> needs {names} to use apps. Open{" "}
        {PRODUCT_NAME} on <OnMachine machine={machine} /> to allow Computer use.
      </>
    );
  }

  const whose =
    owner === undefined ? "your" : actorName(owner, { sentence: true, possessive: true });

  return `${PRODUCT_NAME} on ${whose} Mac needs ${names} to use apps. ${turnOn}`;
}

function useRunsCommands(): boolean {
  return (
    useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.MACHINE_COMMANDS) })
      .data === true
  );
}

function useOnMachine(machineId: string | undefined): boolean {
  const owner = useMacOwner();
  const runsCommands = useRunsCommands();
  const thisDevice = useQuery({ ...appStateQuery, select: selectMachineCommandDevice }).data;

  if (!runsCommands) return false;

  if (machineId !== undefined) return machineId === thisDevice;

  return owner === undefined || (owner.kind === ACTOR_KIND.PERSON && owner.you);
}

export function useOnThatMac(agentId: string | undefined): boolean | undefined {
  const runsCommands = useRunsCommands();
  const asked = runsCommands ? agentId : undefined;
  const standing = useHeld(workspaceToolsQuery(asked));
  const tools = heldValue(standing);
  const onMachine = useOnMachine(tools?.runOnMac?.machine?.id);

  if (asked === undefined || tools !== undefined) return onMachine;

  return standing.standing === HELD_STANDING.NEVER ? undefined : false;
}

export function ComputerPermissionNote({
  tool,
  output,
}: {
  tool: string;
  output: UnparsedWireValue | undefined;
}): ReactNode {
  const owner = useMacOwner();
  const machine = callMachineOf(output);
  const thatMac = useOnMachine(machineCommandMachineId(output));

  const asked = useMutation({
    mutationFn: (permission: GuidedPermission) =>
      askAct(ACT_KIND.PERMISSION_GUIDE_OPEN, { permission }),
  });

  const missing = tool === AGENT_TOOL.COMPUTER ? computerPermissionsMissing(output) : undefined;

  if (missing === undefined) return null;
  const names = computerPermissionsNamed(missing.permissions);
  const [first] = missing.permissions;

  const reopen =
    thatMac &&
    asked.isSuccess &&
    missing.permissions.includes(COMPUTER_PERMISSION.SCREEN_RECORDING);

  return (
    <div className="mt-list-gap mr-0 mb-item-gap ml-transcript-gutter">
      <ErrorState
        failure={UNREPORTED.TOOL}
        remedy={
          thatMac && first !== undefined
            ? { label: OPEN_SYSTEM_SETTINGS, onClick: () => asked.mutate(GUIDED_OF[first]) }
            : undefined
        }
      >
        {noteWords(names, thatMac, machine, owner)}
        {reopen ? ` ${REOPEN}` : null}
        {asked.isError ? ` ${actFailureWords(asked.error)}` : null}
      </ErrorState>
    </div>
  );
}
