import { managesWorkspace } from "@repo/features/workspace-role";
import { PULL_REQUEST_FOOTER_WORDS as WORDS } from "@repo/features/workspace-settings-words";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SettingsSection } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { actMutation } from "../act-mutations.js";
import { rowWrite } from "./row-write.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";
import { SwitchRow } from "./switch-row.js";

export function PullRequestFooterSection({
  workspace,
}: {
  workspace: Workspace;
}): React.JSX.Element {
  const setting = useMutation(actMutation(ACT_KIND.WORKSPACE_PULL_REQUEST_FOOTER_SET));

  return (
    <SettingsSection {...settingsSectionHead(SECTION.WORKSPACE_PULL_REQUESTS)}>
      <SwitchRow
        label={WORDS.LABEL}
        labelReplayUnmasked
        detail={WORDS.DETAIL}
        checked={workspace.pullRequestFooter !== false}
        locked={managesWorkspace(workspace) ? undefined : WORDS.LOCKED}
        write={rowWrite(setting, {
          ask: (on: boolean) => ({ workspaceId: workspace.id, on }),
          refused: () => undefined,
          drawn: ({ on }) => on,
        })}
      />
    </SettingsSection>
  );
}
