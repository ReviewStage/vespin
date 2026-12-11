import { signedInAccountId } from "@repo/credentials/snapshot";
import { DEVICE_STANDING } from "@repo/features/agent-wire";
import type { DevicePlatform } from "@repo/features/device-agent-wire";
import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { type WorkspaceMachine, workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { MACHINE_COMMAND_MODE_LABEL } from "@repo/settings";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import {
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  HoverCardRow,
  STATUS_TONE,
  type WordsMark,
} from "@repo/ui";
import { personActor } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { Duration } from "effect";
import { type ReactNode, useContext } from "react";
import { askAct } from "../act.js";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { workspaceToolsQuery } from "../live-reads.js";
import { useThisMac } from "../machine-name.js";
import { useMemberDirectory } from "../member-directory.js";
import { useOpenSettings } from "../open-settings.js";
import { QUERY_ROOT } from "../query-keys.js";
import { selectAccount, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { DeviceGlyph, DeviceStandingGlyph } from "./runs-on.js";
import { TranscriptAgent } from "./transcript-agent.js";
import { useOpenLink } from "./use-open-link.js";

const FRESH_FOR = Duration.seconds(30);

const UNLISTED_WORDS = "No longer one of the workspace's machines";

function workspaceMachinesQuery(workspaceId: string | undefined) {
  return queryOptions({
    queryKey: [QUERY_ROOT.WORKSPACE_MACHINES, workspaceId],
    queryFn: () =>
      workspaceId === undefined
        ? Promise.reject(new Error("No workspace is listed."))
        : askAct(ACT_KIND.WORKSPACE_MACHINES_READ, { workspaceId }),
    enabled: workspaceId !== undefined,
    staleTime: Duration.toMillis(FRESH_FOR),
    refetchInterval: Duration.toMillis(FRESH_FOR),
    retry: false,
  });
}

interface WorkspaceMachines {
  readonly machines: readonly WorkspaceMachine[];
  readonly reading: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useWorkspaceMachines(
  workspaceId: string | undefined,
  asked = true,
): WorkspaceMachines {
  const read = useQuery({
    ...workspaceMachinesQuery(workspaceId),
    enabled: asked && workspaceId !== undefined,
  });

  return {
    machines: read.data?.machines ?? [],
    reading: asked && workspaceId !== undefined && read.isPending,
    failed: read.isError && !read.isFetching,
    retry: () => void read.refetch(),
  };
}

interface MachineRead {
  readonly machine: WorkspaceMachine | undefined;
  readonly read: boolean;
}

function useMachine(machineId: string | undefined, slug: string): MachineRead {
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspace = workspaces === undefined ? undefined : workspaceOfSlug(workspaces, slug);

  const read = useQuery({
    ...workspaceMachinesQuery(workspace?.id),
    enabled: machineId !== undefined && workspace !== undefined,
  });

  return {
    machine: read.data?.machines.find((each) => each.id === machineId),
    read: read.data !== undefined,
  };
}

export function useReaderId(): string | undefined {
  const directory = useMemberDirectory();
  const account = useAppStateSlice(selectAccount);

  return directory.readerId ?? signedInAccountId(account);
}

export function MachineOwnerFace({ userId }: { userId: string }): ReactNode {
  const { members, former } = useMemberDirectory();
  const readerId = useReaderId();

  if (userId === readerId) return null;
  const name = members?.find((member) => member.userId === userId)?.name ?? "";

  return (
    <ActorMark
      actor={personActor({ userId, name }, members, readerId, former)}
      size={ACTOR_SIZE.INLINE}
    />
  );
}

export function MachineGlyph({
  machine,
}: {
  machine: { readonly online: boolean; readonly platform?: DevicePlatform };
}): React.JSX.Element {
  return (
    <DeviceStandingGlyph
      device={machine}
      standing={machine.online ? DEVICE_STANDING.ONLINE : DEVICE_STANDING.OFFLINE}
    />
  );
}

export function MachineMark({ machineId, workspace }: { machineId: string; workspace: string }) {
  const { machine } = useMachine(machineId, workspace);

  return machine === undefined ? (
    <DeviceGlyph device={undefined} />
  ) : (
    <MachineGlyph machine={machine} />
  );
}

export function MachineChipOwner({
  machineId,
  workspace,
}: {
  machineId: string;
  workspace: string;
}): ReactNode {
  const { machine } = useMachine(machineId, workspace);

  return machine === undefined ? null : <MachineOwnerFace userId={machine.userId} />;
}

export function useMachineNameMark(
  machineId: string | undefined,
  workspace: string,
  words: string,
): WordsMark | undefined {
  const { machine } = useMachine(machineId, workspace);

  if (machine === undefined || !words.endsWith(` ${machine.name}`)) return undefined;

  return {
    at: words.length - machine.name.length,
    mark: <MachineOwnerFace userId={machine.userId} />,
  };
}

export function useMachineOwnerHeard(
  machineId: string | undefined,
  workspace: string,
): string | undefined {
  const { machine } = useMachine(machineId, workspace);
  const { members } = useMemberDirectory();
  const readerId = useReaderId();

  if (machineId === undefined || machine === undefined || machine.userId === readerId) {
    return undefined;
  }

  const owner = members?.find((member) => member.userId === machine.userId)?.name;

  return owner === undefined ? undefined : ` (${owner}'s)`;
}

export function useMachinePress(
  machineId: string | undefined,
  workspace: string,
): (() => void) | undefined {
  const { machine } = useMachine(machineId, workspace);
  const readerId = useReaderId();
  const openSettings = useOpenSettings();
  const openLink = useOpenLink();

  if (machine === undefined) return undefined;
  const { id, userId } = machine;

  if (userId === readerId) return () => openSettings({ page: SETTINGS_VIEW.HOSTS, machineId: id });

  return () =>
    openLink(linkOf({ kind: LINK_DESTINATION.PERSON, userId, machineId: id }, workspace));
}

const MACHINE_CARD_WORDS = {
  ONLINE: "Online",
  OFFLINE: "Offline",
  DEFAULT: "This agent's default machine",
  COMMANDS: "Terminal commands",
  COMPUTER_USE: "Computer use",
  ON: "On",
  OFF: "Off",
} as const;

function machineWhose(input: {
  readonly kind: string;
  readonly isThis: boolean;
  readonly yours: boolean;
  readonly owner: string | undefined;
}): string {
  if (input.isThis) return `This ${input.kind}`;

  if (input.yours) return `Your ${input.kind}`;

  return input.owner === undefined ? input.kind : `${input.owner}'s ${input.kind}`;
}

function MachineSettingsRows({ machine }: { machine: WorkspaceMachine }): React.JSX.Element {
  return (
    <>
      {machine.commandMode === undefined ? null : (
        <HoverCardRow
          look={HOVER_CARD_ROW_LOOK.DETAIL}
          glyph={<GLYPH.TERMINAL />}
          label={MACHINE_CARD_WORDS.COMMANDS}
          end={MACHINE_COMMAND_MODE_LABEL[machine.commandMode]}
        />
      )}
      {machine.computerUse === undefined ? null : (
        <HoverCardRow
          look={HOVER_CARD_ROW_LOOK.DETAIL}
          glyph={<GLYPH.COMPUTER_USE />}
          label={MACHINE_CARD_WORDS.COMPUTER_USE}
          end={machine.computerUse ? MACHINE_CARD_WORDS.ON : MACHINE_CARD_WORDS.OFF}
        />
      )}
    </>
  );
}

export function MachineChipCard({
  machineId,
  workspace,
  name,
}: {
  machineId: string;
  workspace: string;
  name: string;
}): React.JSX.Element {
  const { machine, read } = useMachine(machineId, workspace);
  const { members } = useMemberDirectory();
  const readerId = useReaderId();
  const thisMac = useThisMac();
  const agentId = useContext(TranscriptAgent);
  const routed = useQuery(workspaceToolsQuery(agentId)).data?.runOnMac?.machine?.id;
  const owner = members?.find((member) => member.userId === machine?.userId)?.name;

  const sub =
    machine === undefined
      ? undefined
      : machineWhose({
          kind: DEVICE_PLATFORM_NAME[machine.platform],
          isThis: thisMac?.deviceId === machine.id,
          yours: machine.userId === readerId,
          owner,
        });

  return (
    <HoverCard data-mention-card="">
      <HoverCardHead
        glyph={
          machine === undefined ? (
            <EntityGlyph kind={ENTITY_KIND.MACHINE} />
          ) : (
            <MachineGlyph machine={machine} />
          )
        }
        name={machine?.name ?? name}
        sub={sub}
        corner={
          machine === undefined
            ? undefined
            : machine.online
              ? MACHINE_CARD_WORDS.ONLINE
              : MACHINE_CARD_WORDS.OFFLINE
        }
        cornerTone={machine?.online === true ? STATUS_TONE.COMPLETE : STATUS_TONE.NEUTRAL}
      />
      {machine === undefined ? null : <MachineSettingsRows machine={machine} />}
      {routed === machineId ? <HoverCardNote>{MACHINE_CARD_WORDS.DEFAULT}</HoverCardNote> : null}
      {read && machine === undefined ? <HoverCardNote>{UNLISTED_WORDS}</HoverCardNote> : null}
    </HoverCard>
  );
}
