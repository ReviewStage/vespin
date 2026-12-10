import type { AgentSummary } from "@repo/features/agent-wire";
import { loadingWords } from "@repo/features/words";
import { SettingsDialog, SpinnerRegion, useKeptShown, whileKeptShown } from "@repo/ui";
import { LANDED_FAILURE, LazyBoundary } from "@repo/ui/lazy-boundary";
import { useEffect, useState } from "react";
import type { AgentsControl } from "../tasks/use-agents.js";
import type { MenuAction } from "./action-menu.js";
import { type ManagerSettingsPage, useManagerSettingsPage } from "./manager-settings-page.js";
import {
  MANAGER_SETTINGS_SECTION,
  MANAGER_SETTINGS_SECTIONS,
  MANAGER_SETTINGS_UNNAMED,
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
  readonly section: ManagerSettingsSection;
  readonly onClose: () => void;
  readonly page: ManagerSettingsPage;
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
  const page = useManagerSettingsPage(agent.id, open && shown);

  const dialog = asked ? (
    <SettingsDialog
      open={open && shown}
      title={agent.title ?? MANAGER_SETTINGS_UNNAMED}
      titleReplayMasked={agent.title !== undefined}
      sections={MANAGER_SETTINGS_SECTIONS}
      current={section}
      onChoose={setSection}
      onDismiss={close}
    >
      <LazyBoundary
        fallback={<SpinnerRegion label={loadingWords("the settings")} />}
        loaded={managerSettingsLoaded}
        landedFailure={LANDED_FAILURE.PASSED_UP}
      >
        <MANAGER_SETTINGS_BODY
          agent={agent}
          agents={agents}
          acts={acts}
          section={section}
          onClose={close}
          page={page}
        />
      </LazyBoundary>
    </SettingsDialog>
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
