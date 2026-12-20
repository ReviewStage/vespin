import { DEVICE_STANDING } from "@repo/features/agent-wire";
import { MACHINES_WORDS } from "@repo/features/machines-settings-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { loadingWords, readFailedWords } from "@repo/features/words";
import type { Workspace, WorkspaceMachine } from "@repo/features/workspace-wire";
import {
  SETTINGS_ROW_STATE,
  SettingsFacts,
  SettingsRow,
  type SettingsRowSkeletonLayout,
  SettingsRowStateLine,
  SettingsRowsSkeleton,
  SettingsSection,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { useWorkspaceDirectory } from "../member-directory.js";
import { useWorkspaceMachines } from "../tasks/workspace-machines.js";
import { MachineMark } from "./machine-standing.js";
import { ReadFailed } from "./marks.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const TEAM_MACHINES_SKELETON: readonly SettingsRowSkeletonLayout[] = [
  { described: true, controls: [], end: [] },
];

function TeamMachineRow({
  machine,
  owner,
}: {
  machine: WorkspaceMachine;
  owner: string | undefined;
}): React.JSX.Element {
  return (
    <SettingsRow
      leading={
        <MachineMark
          platform={machine.platform}
          standing={machine.online ? DEVICE_STANDING.ONLINE : DEVICE_STANDING.OFFLINE}
        />
      }
      label={<ReplayMask>{machine.name}</ReplayMask>}
      description={
        <SettingsFacts>
          {owner === undefined ? null : <ReplayMask>{owner}</ReplayMask>}
          {machine.shared === true ? null : (
            <SettingsRowStateLine state={SETTINGS_ROW_STATE.PLAIN}>
              {MACHINES_WORDS.NOT_SHARED}
            </SettingsRowStateLine>
          )}
        </SettingsFacts>
      }
    />
  );
}

export function TeamMachinesSection({
  workspace,
  readerId,
}: {
  workspace: Workspace;
  readerId: string;
}): React.JSX.Element | null {
  const read = useWorkspaceMachines(workspace.id);
  const directory = useWorkspaceDirectory(workspace);
  const theirs = read.machines.filter((machine) => machine.userId !== readerId);

  const ownerOf = (userId: string) =>
    directory.members?.find((member) => member.userId === userId)?.name;

  if (!read.reading && !read.failed && theirs.length === 0) return null;

  return (
    <SettingsSection {...settingsSectionHead(SECTION.TEAM_MACHINES)}>
      {read.failed ? (
        <ReadFailed
          line={readFailedWords("your team's machines")}
          surface={FAILURE_SURFACE.WORKSPACE_MACHINES_READ}
          error={undefined}
          onRetry={read.retry}
        />
      ) : read.reading ? (
        <SettingsRowsSkeleton
          label={loadingWords("your team's machines")}
          rows={TEAM_MACHINES_SKELETON}
        />
      ) : (
        theirs.map((machine) => (
          <TeamMachineRow key={machine.id} machine={machine} owner={ownerOf(machine.userId)} />
        ))
      )}
    </SettingsSection>
  );
}
