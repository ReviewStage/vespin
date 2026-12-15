import { PERSISTENT_REASONING_WORDS as WORDS } from "@repo/features/workspace-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SettingsSection } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { actMutation } from "../act-mutations.js";
import { rowWrite } from "./row-write.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SwitchRow } from "./switch-row.js";

export function PersistentReasoningSection({
  workspace,
}: {
  workspace: Workspace;
}): React.JSX.Element {
  const setting = useMutation(actMutation(ACT_KIND.WORKSPACE_PERSISTENT_REASONING_SET));

  return (
    <SettingsSection {...settingsSectionHead(SECTION.WORKSPACE_AGENTS)}>
      <SwitchRow
        label={WORDS.LABEL}
        labelReplayUnmasked
        detail={WORDS.DETAIL}
        checked={workspace.persistentReasoning === true}
        write={rowWrite(setting, {
          ask: (on: boolean) => ({ workspaceId: workspace.id, on }),
          refused: () => undefined,
          drawn: ({ on }) => on,
        })}
      />
    </SettingsSection>
  );
}
