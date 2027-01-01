import { PERSON_PAGE_WORDS } from "@repo/features/person-page-words";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  GAP,
  Inline,
  SettingsBlock,
  SettingsSection,
} from "@repo/ui";
import { ChartColumnIcon } from "@repo/ui/icons";
import { useState } from "react";
import { useOpenSettings } from "../open-settings.js";
import { IncludeAgentsRow, USAGE_OF } from "../settings/include-agents-row.js";
import { ManagerUsage, ManagerUsageTotals } from "../settings/usage-overview.js";

const TITLE = {
  EVERYONE: "Last 30 days",
  YOURS: "Your last 30 days",
} as const;

export function ManagerUsageSection({
  workspace,
  manager,
  onClose,
}: {
  workspace: Workspace;
  manager: { readonly id: string; readonly title: string | null };
  onClose: () => void;
}): React.JSX.Element {
  const openSettings = useOpenSettings();
  const [includeAgents, setIncludeAgents] = useState(true);
  const manages = managesWorkspace(workspace);

  const usage = {
    workspaceId: workspace.id,
    managerAgentId: manager.id,
    manages,
    includeAgents,
  };

  return (
    <SettingsSection
      title={manages ? TITLE.EVERYONE : TITLE.YOURS}
      action={
        <Inline gap={GAP.CONTROL}>
          <ManagerUsageTotals {...usage} />
          <Button
            variant={BUTTON_VARIANT.QUIET}
            size={BUTTON_SIZE.COMPACT}
            icon={<ChartColumnIcon />}
            onClick={() => {
              onClose();
              openSettings({
                page: SETTINGS_VIEW.USAGE,
                workspaceId: workspace.id,
                usageManager: { agentId: manager.id, title: manager.title },
              });
            }}
          >
            {PERSON_PAGE_WORDS.OPEN_USAGE}
          </Button>
        </Inline>
      }
    >
      <IncludeAgentsRow
        of={USAGE_OF.MANAGER}
        included={includeAgents}
        onChange={setIncludeAgents}
      />
      <SettingsBlock>
        <ManagerUsage {...usage} />
      </SettingsBlock>
    </SettingsSection>
  );
}
