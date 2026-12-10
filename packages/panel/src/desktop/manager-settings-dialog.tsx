import type { AgentSummary } from "@repo/features/agent-wire";
import { useKeptShown, whileKeptShown } from "@repo/ui";
import { LazyBoundary } from "@repo/ui/lazy-boundary";
import { useEffect, useState } from "react";
import type { AgentsControl } from "../tasks/use-agents.js";
import type { MenuAction } from "./action-menu.js";
import {
  MANAGER_SETTINGS_SECTION,
  type ManagerSettingsSection,
} from "./manager-settings-section.js";
import { MANAGER_SETTINGS_BODY, managerSettingsLoaded } from "./pages-on-demand.js";

export type ManagerSettingsSubject = AgentSummary & {
  readonly workspaceId?: string | undefined;
};

export type ManagerSettingsDoors = AgentsControl;

export interface ManagerSettingsActs {
  readonly renamable: boolean;
  readonly archive: MenuAction | undefined;
  readonly archiving: boolean;
  readonly deletion: MenuAction | undefined;
}

export interface ManagerSettingsAsk {
  readonly ask: () => void;
  readonly dialog: React.ReactNode;
}

export interface ManagerSettingsBodyProps {
  readonly agent: ManagerSettingsSubject;
  readonly agents: ManagerSettingsDoors;
  readonly acts: ManagerSettingsActs;
  readonly open: boolean;
  readonly section: ManagerSettingsSection;
  readonly onChoose: (section: ManagerSettingsSection) => void;
  readonly onClose: () => void;
}

export function useManagerSettingsDialog(
  agent: ManagerSettingsSubject,
  agents: ManagerSettingsDoors,
  acts: ManagerSettingsActs,
  shown: boolean,
): ManagerSettingsAsk {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  const [section, setSection] = useState<ManagerSettingsSection>(MANAGER_SETTINGS_SECTION.GENERAL);
  const close = () => setOpen(false);
  const pane = useKeptShown();
  useEffect(() => whileKeptShown(pane, () => () => setOpen(false)), [pane]);

  const dialog = asked ? (
    <LazyBoundary fallback={null} loaded={managerSettingsLoaded}>
      <MANAGER_SETTINGS_BODY
        agent={agent}
        agents={agents}
        acts={acts}
        open={open && shown}
        section={section}
        onChoose={setSection}
        onClose={close}
      />
    </LazyBoundary>
  ) : null;

  return {
    ask: () => {
      setSection(MANAGER_SETTINGS_SECTION.GENERAL);
      agents.readModels();
      setAsked(true);
      setOpen(true);
    },
    dialog,
  };
}
