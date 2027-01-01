import type { AgentSummary } from "@repo/features/agent-wire";
import { loadingWords } from "@repo/features/words";
import { SettingsDialog, SpinnerRegion, useKeptShown, whileKeptShown } from "@repo/ui";
import { LANDED_FAILURE, LazyBoundary } from "@repo/ui/lazy-boundary";
import type { Store } from "@tanstack/react-store";
import { useEffect, useState } from "react";
import type { AgentsControl } from "../tasks/use-agents.js";
import type { MenuAction } from "./action-menu.js";
import { type ManagerSettingsPage, useManagerSettingsPage } from "./manager-settings-page.js";
import {
  MANAGER_SETTINGS,
  MANAGER_SETTINGS_SECTION,
  type ManagerSettingsSection,
  managerSettingsSections,
} from "./manager-settings-section.js";
import { MANAGER_SETTINGS_BODY, managerSettingsLoaded } from "./pages-on-demand.js";

export type ManagerSettingsSubject = AgentSummary & {
  readonly workspaceId?: string | undefined;
};

export type ManagerSettingsDoors = AgentsControl;

export interface ManagerSettingsActs {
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
  readonly beneath?: React.ReactNode;
  readonly instructionsDraft?: Store<string | undefined> | undefined;
}

export function useManagerSettingsDialog(
  agent: ManagerSettingsSubject,
  agents: ManagerSettingsDoors,
  acts: ManagerSettingsActs,
  shown: boolean,
): ManagerSettingsAsk {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<ManagerSettingsSection>(MANAGER_SETTINGS_SECTION.GENERAL);
  const close = () => setOpen(false);
  const pane = useKeptShown();
  useEffect(() => whileKeptShown(pane, () => () => setOpen(false)), [pane]);
  const page = useManagerSettingsPage(agent.id, open && shown);

  const dialog = (
    <SettingsDialog
      open={open && shown}
      title={MANAGER_SETTINGS}
      subject={agent.title ?? undefined}
      sections={managerSettingsSections(agent)}
      current={section}
      onChoose={setSection}
      onDismiss={close}
    >
      <LazyBoundary
        fallback={<SpinnerRegion delay label={loadingWords("the settings")} />}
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
  );

  return {
    ask: () => {
      setSection(MANAGER_SETTINGS_SECTION.GENERAL);
      agents.readModels();
      setOpen(true);
    },
    dialog,
  };
}
