import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { cleanMachineName, machineName } from "@repo/features/machine-name";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue } from "@repo/host/held-read";
import { agentWorkspaceToolsQuery, useRead } from "@repo/host/react";
import {
  Badge,
  GAP,
  Inline,
  type MenuLastLine,
  type MenuRow,
  STATUS_TONE,
  SUBMENU_WIDTH,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { WorkspaceToolsAnswer } from "@repo/wire/agents";
import type { DefaultMachine } from "@repo/wire/task-followers";
import {
  type Mutation,
  mutationOptions,
  useMutation,
  useMutationState,
} from "@tanstack/react-query";
import { useMemo } from "react";
import { type ActResult, type ActVariables, toastActFailure } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { personActor } from "../actor-model.js";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { useThisMac } from "../machine-name.js";
import { useMemberDirectory } from "../member-directory.js";
import { showToast } from "../toast.js";
import { MachineGlyph } from "./workspace-machines.js";

const ALL_MACHINES_ROW = "all-machines";

const MACHINE_LIST_WORDS = {
  HEADING: "It can also run commands on",
  USES_MAC: "Terminal · Computer use",
  USES_OTHER: "Terminal",
  DEFAULT: "Default",
  OFFLINE: "Offline",
  all: (count: number) => `All ${count} machines`,
  more: (count: number) => `${count} more`,
  NOTE: "It chooses a machine per command. Pick a machine to make it the default.",
  REFUSED: "Couldn't change the default machine.",
} as const;

function useAgentTools(agentId: string | undefined): WorkspaceToolsAnswer | undefined {
  return heldValue(useRead(agentWorkspaceToolsQuery(agentId)));
}

interface CallRouteMachine {
  readonly id: string;
  readonly name: string;
}

export type CallRoute = (named: string | undefined) => CallRouteMachine | undefined;

function machineNamed(
  machines: readonly DefaultMachine[],
  named: string,
): DefaultMachine | undefined {
  const byId = machines.find((listed) => listed.id === named);

  if (byId !== undefined) return byId;
  const wanted = cleanMachineName(named).toLowerCase();

  const byName = machines.filter(
    (listed) => cleanMachineName(listed.name).toLowerCase() === wanted,
  );

  return byName.length === 1 ? byName[0] : undefined;
}

function callRouteOf(tools: WorkspaceToolsAnswer | undefined): CallRoute {
  const routed = tools?.runOnMac?.machine;
  const machines = tools?.machines ?? [];

  return (named) => {
    const machine = named === undefined ? routed : machineNamed(machines, named);

    return machine === undefined ? undefined : { id: machine.id, name: machine.name };
  };
}

export function useCallRoute(agentId: string | undefined): CallRoute {
  const tools = useAgentTools(agentId);

  return useMemo(() => callRouteOf(tools), [tools]);
}

function defaultMachineMutation(agentId: string) {
  return mutationOptions({
    ...actMutation(ACT_KIND.AGENTS_SET_DEFAULT_MACHINE),
    onSuccess: (answer) => {
      if (!("failure" in answer)) return;
      showToast({
        words: MACHINE_LIST_WORDS.REFUSED,
        tone: STATUS_TONE.DANGER,
        failure: { surface: FAILURE_SURFACE.ACT, cause: answer, about: { agentId } },
      });
    },
    onError: (cause) =>
      toastActFailure({
        surface: FAILURE_SURFACE.ACT,
        act: ACT_KIND.AGENTS_SET_DEFAULT_MACHINE,
        cause,
        about: { agentId },
      }),
  });
}

type DefaultMachinePick = ActVariables<typeof ACT_KIND.AGENTS_SET_DEFAULT_MACHINE>;

interface PickState {
  readonly pick: DefaultMachinePick | undefined;
  readonly out: boolean;
  readonly at: number;
}

function usePickedMachine(agentId: string): string | undefined {
  const picks = useMutationState<
    PickState,
    Mutation<ActResult<typeof ACT_KIND.AGENTS_SET_DEFAULT_MACHINE>, Error, DefaultMachinePick>
  >({
    filters: { mutationKey: actMutation(ACT_KIND.AGENTS_SET_DEFAULT_MACHINE).mutationKey },
    select: (mutation) => ({
      pick: mutation.state.variables,
      out: mutation.state.status === "pending",
      at: mutation.state.submittedAt,
    }),
  });

  const newest = picks
    .filter((each) => each.pick?.agentId === agentId)
    .reduce<PickState | undefined>(
      (latest, each) => (latest === undefined || each.at >= latest.at ? each : latest),
      undefined,
    );

  return newest?.out === true ? newest.pick?.machineId : undefined;
}

export function MachineValue({
  name,
  face,
}: {
  name: string;
  face: React.ReactNode;
}): React.JSX.Element {
  const words = (
    <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
      <ReplayPrivate>{name}</ReplayPrivate>
    </Text>
  );

  if (face === undefined) return words;

  return (
    <Inline gap={GAP.ICON} wrap={false}>
      {face}
      {words}
    </Inline>
  );
}

const MACHINES_LISTED = 3;

function machineUses(machine: DefaultMachine): string {
  return machine.platform === DEVICE_PLATFORM.DARWIN
    ? MACHINE_LIST_WORDS.USES_MAC
    : MACHINE_LIST_WORDS.USES_OTHER;
}

function machinesFirst(
  machines: readonly DefaultMachine[],
  chosenId: string | undefined,
): readonly DefaultMachine[] {
  const rank = (machine: DefaultMachine) => (machine.id === chosenId ? 0 : machine.online ? 1 : 2);

  return [...machines].sort((one, other) => rank(one) - rank(other));
}

export interface ReachableMachines {
  readonly rows: readonly MenuRow[];
  readonly onPick: (id: string) => void;
  readonly lastLine: MenuLastLine;
}

export function useReachableMachines(agentId: string, folds = true): ReachableMachines | undefined {
  const tools = useAgentTools(agentId);
  const { mutate: setDefault } = useMutation(defaultMachineMutation(agentId));
  const pickedId = usePickedMachine(agentId);
  const thisMac = useThisMac();
  const { members, readerId, former } = useMemberDirectory();
  const machines: readonly DefaultMachine[] = tools?.machines ?? [];

  if (tools?.runOnMac === undefined || machines.length === 0) return undefined;
  const chosenId = pickedId ?? tools.runOnMac.machine?.id;
  const listed = machines.map((machine) => ({ deviceId: machine.id, name: machine.name }));

  const nameOf = (machine: DefaultMachine) =>
    machineName({ deviceId: machine.id, name: machine.name }, listed, thisMac);

  const faceOf = (owner: DefaultMachine["owner"]) =>
    owner.userId === readerId ? undefined : (
      <ActorMark actor={personActor(owner, members, readerId, former)} size={ACTOR_SIZE.INLINE} />
    );

  const endOf = (machine: DefaultMachine) => {
    if (machine.id === chosenId) return <Badge>{MACHINE_LIST_WORDS.DEFAULT}</Badge>;

    return machine.online ? undefined : (
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        {MACHINE_LIST_WORDS.OFFLINE}
      </Text>
    );
  };

  const rowOf = (machine: DefaultMachine): MenuRow => ({
    id: machine.id,
    label: nameOf(machine),
    icon: <MachineGlyph machine={machine} />,
    before: faceOf(machine.owner),
    detail: machineUses(machine),
    detailUnder: true,
    end: endOf(machine),
    section: MACHINE_LIST_WORDS.HEADING,
    replayMasked: true,
  });

  const pick = (machineId: string) => {
    if (machineId !== chosenId) setDefault({ agentId, machineId });
  };

  const ordered = machinesFirst(machines, chosenId);
  const whole = !folds || ordered.length <= MACHINES_LISTED + 1;
  const listing = whole ? ordered.length : MACHINES_LISTED;
  const shown = ordered.slice(0, listing).map(rowOf);
  const folded = ordered.length - listing;

  const all: readonly MenuRow[] =
    folded <= 0
      ? []
      : [
          {
            id: ALL_MACHINES_ROW,
            label: MACHINE_LIST_WORDS.all(ordered.length),
            icon: <GLYPH.HOST aria-hidden="true" />,
            end: (
              <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                {MACHINE_LIST_WORDS.more(folded)}
              </Text>
            ),
            section: MACHINE_LIST_WORDS.HEADING,
            submenu: {
              label: MACHINE_LIST_WORDS.HEADING,
              heading: MACHINE_LIST_WORDS.HEADING,
              rows: ordered.map((machine) => ({
                ...rowOf(machine),
                end: undefined,
                section: undefined,
              })),
              value: chosenId,
              width: SUBMENU_WIDTH.WIDE,
              onPick: pick,
            },
          },
        ];

  return {
    rows: [...shown, ...all],
    onPick: (id) => {
      if (machines.some((machine) => machine.id === id)) pick(id);
    },
    lastLine: { words: MACHINE_LIST_WORDS.NOTE },
  };
}
