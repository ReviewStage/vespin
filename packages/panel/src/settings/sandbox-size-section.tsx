import { SANDBOX_SIZE_WORDS as WORDS } from "@repo/features/cloud-environment-words";
import {
  SANDBOX_SIZE,
  SANDBOX_VCPU_SIZES,
  type SandboxVcpus,
  sandboxSizeWords,
  sandboxVcpusOf,
} from "@repo/features/sandbox-size";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { readingWords } from "@repo/features/words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import {
  SETTINGS_SKELETON_CONTROL,
  type SettingsRowSkeletonLayout,
  SettingsRowsSkeleton,
  SettingsSection,
} from "@repo/ui";
import { useChooseSandboxSize, useSandboxSize } from "../workspace-sandbox-size.js";
import { ReadFailed } from "./marks.js";
import { rowWrite } from "./row-write.js";
import { SelectRow } from "./select-row.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const SIZE_ROW_SKELETON: SettingsRowSkeletonLayout = {
  described: false,
  controls: [SETTINGS_SKELETON_CONTROL.SELECT],
};

const SIZE_OPTIONS = SANDBOX_VCPU_SIZES.map((vcpus) => ({
  value: vcpus,
  label: sandboxSizeWords(vcpus),
  tag: vcpus === SANDBOX_SIZE.VCPUS ? WORDS.DEFAULT : undefined,
}));

function SizeRow({
  workspace,
  vcpus,
}: {
  workspace: Workspace;
  vcpus: SandboxVcpus;
}): React.JSX.Element {
  const choosing = useChooseSandboxSize(workspace.id);

  return (
    <SelectRow
      label={WORDS.SIZE}
      labelReplayUnmasked
      value={vcpus}
      options={SIZE_OPTIONS}
      parse={sandboxVcpusOf}
      locked={managesWorkspace(workspace) ? undefined : WORDS.LOCKED}
      write={rowWrite(choosing, {
        ask: (chosen: SandboxVcpus) => chosen,
        refused: () => undefined,
        drawn: (asked) => asked,
      })}
    />
  );
}

export function SandboxSizeSection({
  workspace,
}: {
  workspace: Workspace;
}): React.JSX.Element | null {
  const size = useSandboxSize(workspace.id);

  if (!size.sizable) return null;

  return (
    <SettingsSection {...settingsSectionHead(SECTION.ENVIRONMENT_SANDBOX)} caption={WORDS.CAPTION}>
      {size.failed ? (
        <ReadFailed
          line={WORDS.READ_FAILED}
          surface={FAILURE_SURFACE.WORKSPACE_SANDBOX_SIZE_READ}
          error={size.error}
          onRetry={size.retry}
        />
      ) : size.vcpus === undefined && !size.read ? (
        <SettingsRowsSkeleton label={readingWords("the sandbox size")} rows={[SIZE_ROW_SKELETON]} />
      ) : (
        <SizeRow workspace={workspace} vcpus={size.vcpus ?? SANDBOX_SIZE.VCPUS} />
      )}
    </SettingsSection>
  );
}
