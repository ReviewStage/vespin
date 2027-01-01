import { loadingWords } from "@repo/features/words";
import {
  DETAIL_PAGE_INSET,
  DetailPage,
  EmptyState,
  GAP,
  GroupHeader,
  PAGE_FRAME,
  PAGE_WIDTH,
  SpinnerRegion,
  Stack,
} from "@repo/ui";
import { LANDED_FAILURE, LazyBoundary } from "@repo/ui/lazy-boundary";
import type { Store } from "@tanstack/react-store";
import { useEffect } from "react";
import { inviteFromDemo, useInDemo } from "../demo-invite.js";
import { useAgentEnding } from "./agent-actions.js";
import { MANAGER_SIDEBAR_TAB } from "./manager-page-held.js";
import type { ManagerSettingsDoors, ManagerSettingsSubject } from "./manager-settings-dialog.js";
import { useManagerSettingsPage } from "./manager-settings-page.js";
import {
  MANAGER_SETTINGS_SECTION,
  type ManagerSettingsSection,
  managerSettingsSections,
} from "./manager-settings-section.js";
import { MANAGER_SIDEBAR_LOOK } from "./manager-sidebar.js";
import { MANAGER_SETTINGS_BODY, managerSettingsLoaded } from "./pages-on-demand.js";

const LOOK = MANAGER_SIDEBAR_LOOK[MANAGER_SIDEBAR_TAB.SETTINGS];

const DRAWN_ELSEWHERE: readonly ManagerSettingsSection[] = [
  MANAGER_SETTINGS_SECTION.GENERAL,
  MANAGER_SETTINGS_SECTION.AUTOMATIONS,
];

interface SidebarSettingsProps {
  agent: ManagerSettingsSubject;
  agents: ManagerSettingsDoors;
  shown: boolean;
  instructionsDraft: Store<string | undefined>;
}

export function ManagerSidebarSettings(props: SidebarSettingsProps): React.JSX.Element {
  const demo = useInDemo();

  return demo ? (
    <EmptyState
      icon={LOOK.icon}
      title={LOOK.label}
      action={{ label: "Open settings", onClick: inviteFromDemo }}
    />
  ) : (
    <InlineSettings {...props} />
  );
}

function InlineSettings({
  agent,
  agents,
  shown,
  instructionsDraft,
}: SidebarSettingsProps): React.JSX.Element {
  const ending = useAgentEnding(agent, agents, { shown });
  const page = useManagerSettingsPage(agent.id, shown);
  const { readModels } = agents;
  useEffect(() => readModels(), [readModels]);

  const body = { agent, agents, acts: ending, page, onClose: () => undefined };

  const folded = managerSettingsSections(agent).filter(({ id }) => !DRAWN_ELSEWHERE.includes(id));

  return (
    <DetailPage
      frame={PAGE_FRAME.TOOLBAR}
      subject={agent.id}
      label={LOOK.label}
      width={PAGE_WIDTH.FULL}
      inset={DETAIL_PAGE_INSET.READING}
    >
      <LazyBoundary
        fallback={<SpinnerRegion delay label={loadingWords("the settings")} />}
        loaded={managerSettingsLoaded}
        landedFailure={LANDED_FAILURE.PASSED_UP}
      >
        <Stack gap={GAP.SECTION}>
          <MANAGER_SETTINGS_BODY
            {...body}
            section={MANAGER_SETTINGS_SECTION.GENERAL}
            instructionsDraft={instructionsDraft}
            beneath={
              <Stack gap={GAP.TIGHT}>
                {folded.map(({ id, title, icon }) => (
                  <GroupHeader
                    key={id}
                    label={title}
                    glyph={icon}
                    fold={{ defaultOpen: id === MANAGER_SETTINGS_SECTION.SHARING }}
                  >
                    <div className="flex flex-col gap-section-gap pt-ui-4 pb-ui-12">
                      <MANAGER_SETTINGS_BODY {...body} section={id} />
                    </div>
                  </GroupHeader>
                ))}
              </Stack>
            }
          />
        </Stack>
      </LazyBoundary>
      {ending.dialog}
    </DetailPage>
  );
}
