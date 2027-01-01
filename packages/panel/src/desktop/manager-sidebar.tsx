import { ENTITY_KIND } from "@repo/features/entity-kind";
import {
  MANAGER_VIEW,
  MANAGER_VIEW_WORDS,
  type ManagerView,
} from "@repo/features/manager-overview-model";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
import {
  BACK_BUTTON_LOOK,
  BackButton,
  Button,
  Fill,
  IconButton,
  PANE_BAR_SIZE,
  PaneBar,
  SidePanelIcon,
  Tab,
  Tooltip,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { TAB_WORDS } from "@repo/ui/tab-strip-model";
import { useSelector } from "@tanstack/react-store";
import { Schema } from "effect";
import { type ReactNode, useCallback, useId } from "react";
import { useAppCommand } from "../app-commands.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useSteadyDoor } from "../steady-door.js";
import { stripTabLook, untitledStripTab } from "../tasks/strip-tab-kinds.js";
import { ManagerGlyph, tabLook } from "../tasks/tab-look.js";
import { usePinnedThreads } from "../tasks/use-pinned-threads.js";
import type { SidePanelControl, SidePanelTab } from "../tasks/use-side-panel.js";
import { keptKey, useKept } from "../use-kept.js";
import type { MenuEntry } from "./action-menu.js";
import {
  MANAGER_SIDEBAR_OPENED,
  MANAGER_SIDEBAR_TAB,
  type ManagerPageHeld,
  type ManagerSidebarOpened,
  type ManagerSidebarShown,
  type ManagerSidebarTab,
  withSidebarShown,
} from "./manager-page-held.js";
import { TabStrip } from "./tab-strip.js";
import { THREAD_PANE_WORDS } from "./thread-pane.js";

interface SidebarTabLook {
  readonly label: string;
  readonly icon: React.JSX.Element;
}

export const MANAGER_SIDEBAR_LOOK = {
  [MANAGER_SIDEBAR_TAB.OVERVIEW]: { label: "Overview", icon: <GLYPH.STATUS /> },
  [MANAGER_SIDEBAR_TAB.INBOX]: { label: "Inbox", icon: <GLYPH.INBOX /> },
  [MANAGER_SIDEBAR_TAB.AUTOMATIONS]: {
    label: "Automations",
    icon: <EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />,
  },
  [MANAGER_SIDEBAR_TAB.SETTINGS]: { label: "Settings", icon: <GLYPH.SETTINGS /> },
} as const satisfies Record<ManagerSidebarTab, SidebarTabLook>;

const FIXED_TABS: readonly ManagerSidebarTab[] = Object.values(MANAGER_SIDEBAR_TAB);

const TAB_OF_VIEW: Partial<Record<ManagerView, ManagerSidebarShown>> = {
  [MANAGER_VIEW.OVERVIEW]: MANAGER_SIDEBAR_TAB.OVERVIEW,
  [MANAGER_VIEW.INBOX]: MANAGER_SIDEBAR_TAB.INBOX,
  [MANAGER_VIEW.CHAT_PINS]: MANAGER_SIDEBAR_OPENED.PINNED,
};

export function sidebarTabOfView(view: ManagerView): ManagerSidebarShown | undefined {
  return TAB_OF_VIEW[view];
}

const keptSidebarSchema = Schema.Struct({
  open: Schema.Boolean,
  width: Schema.optional(Schema.Number),
});

const KEPT_SIDEBAR = keptKey("app.managerSidebar", Schema.fromJsonString(keptSidebarSchema));

const FIRST_LAUNCH: typeof keptSidebarSchema.Type = { open: false };

function isFixed(tab: ManagerSidebarShown): tab is ManagerSidebarTab {
  return FIXED_TABS.some((fixed) => fixed === tab);
}

export interface ManagerSidebarControl {
  readonly open: boolean;
  readonly tab: ManagerSidebarShown;
  readonly opened: readonly ManagerSidebarOpened[];
  readonly width: number | undefined;
  readonly show: (tab: ManagerSidebarShown) => void;
  readonly onChoose: (tab: ManagerSidebarShown) => void;
  readonly leave: (tab: ManagerSidebarOpened) => void;
  readonly onToggle: () => void;
  readonly onHide: () => void;
  readonly onResize: (width: number | undefined) => void;
}

export function useManagerSidebar({
  on,
  held,
  panel,
}: {
  on: boolean;
  held: ManagerPageHeld;
  panel: Pick<SidePanelControl, "open" | "tab" | "strip" | "onSetOpen">;
}): ManagerSidebarControl {
  const [kept, , changeKept] = useKept(KEPT_SIDEBAR, FIRST_LAUNCH);
  const { recent, sinceOpened } = useSelector(held.sidebar);
  const thread = useSelector(held.besideThread);
  const { PINNED, THREAD, PANEL } = MANAGER_SIDEBAR_OPENED;

  const standing: Record<ManagerSidebarOpened, boolean> = {
    [PINNED]: recent.includes(PINNED),
    [THREAD]: thread !== undefined,
    [PANEL]: panel.tab !== undefined && panel.strip.length > 0,
  };

  const stands = (tab: ManagerSidebarShown) => isFixed(tab) || standing[tab];
  const opened = [PINNED, THREAD, PANEL].filter((tab) => standing[tab]);

  const tab = panel.open
    ? PANEL
    : (recent.findLast((each) => each !== PANEL && stands(each)) ?? MANAGER_SIDEBAR_TAB.OVERVIEW);

  const open = on && (kept.open || panel.open || sinceOpened.some(stands));

  const turnTo = (next: ManagerSidebarShown) => {
    held.sidebar.setState((was) =>
      open ? withSidebarShown(was, tab, next) : withSidebarShown({ ...was, sinceOpened: [] }, next),
    );

    if (panel.open !== (next === PANEL)) panel.onSetOpen(next === PANEL);
  };

  const keepOpen = (next: boolean) =>
    changeKept((was) => (was.open === next ? was : { ...was, open: next }));

  const show = useSteadyDoor(turnTo);

  const onHide = () => {
    keepOpen(false);
    held.sidebar.setState((was) => ({ ...withSidebarShown(was, tab), sinceOpened: [] }));

    if (panel.open) panel.onSetOpen(false);
  };

  const onResize = useCallback(
    (width: number | undefined) => changeKept((was) => ({ ...was, width })),
    [changeKept],
  );

  return {
    open,
    tab,
    opened,
    width: kept.width,
    show,
    onChoose: (next) => {
      turnTo(next);

      if (isFixed(next)) keepOpen(true);
    },
    leave: (leaving) => {
      const without = (tabs: readonly ManagerSidebarShown[]) =>
        tabs.filter((each) => each !== leaving);

      const left = { recent: without(recent), sinceOpened: without(sinceOpened) };
      held.sidebar.setState(() => left);
      const staysOpen = kept.open || left.sinceOpened.some(stands);

      if (staysOpen && tab === leaving && left.recent.findLast(stands) === PANEL) {
        panel.onSetOpen(true);
      }
    },
    onToggle: () => {
      if (open) {
        onHide();

        return;
      }

      keepOpen(true);

      if (recent.findLast(stands) === PANEL) panel.onSetOpen(true);
    },
    onHide,
    onResize,
  };
}

export interface ManagerSidebarDoors {
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly pinnedShown: boolean;
  readonly onPinned: () => void;
  readonly transcript: MenuEntry | undefined;
}

export function ManagerSidebarButtons({
  managerId,
  sidebar,
}: {
  managerId: string;
  sidebar: ManagerSidebarDoors;
}): React.JSX.Element {
  const pinned = usePinnedThreads(managerId).threads?.length ?? 0;
  const label = sidebar.open ? "Hide panel" : "Show panel";
  const pinnedLabel = MANAGER_VIEW_WORDS[MANAGER_VIEW.CHAT_PINS];
  useAppCommand(APP_COMMAND.TOGGLE_SIDE_PANEL, sidebar.onToggle);

  return (
    <>
      {pinned === 0 ? null : (
        <Tooltip label={pinnedLabel}>
          <Button
            icon={<GLYPH.PIN />}
            pressed={sidebar.pinnedShown}
            label={`${pinnedLabel}, ${pinned}`}
            onClick={sidebar.onPinned}
          >
            {String(pinned)}
          </Button>
        </Tooltip>
      )}
      <Tooltip label={label} keys={commandKeys(APP_COMMAND.TOGGLE_SIDE_PANEL)} fixedCopy>
        <IconButton
          icon={<SidePanelIcon />}
          label={label}
          aria-expanded={sidebar.open}
          onClick={sidebar.onToggle}
        />
      </Tooltip>
    </>
  );
}

export function TranscriptBar({ onBack }: { onBack: () => void }): React.JSX.Element {
  return (
    <PaneBar
      size={PANE_BAR_SIZE.HEAD}
      start={
        <BackButton
          look={BACK_BUTTON_LOOK.GLYPH}
          label={THREAD_PANE_WORDS.BACK}
          place={THREAD_PANE_WORDS.BACK_PLACE}
          keys={undefined}
          onBack={onBack}
        />
      }
      title={MANAGER_VIEW_WORDS[MANAGER_VIEW.TRANSCRIPT]}
    />
  );
}

export type ManagerSidebarBodies = Readonly<Record<ManagerSidebarShown, () => ReactNode>>;

function openedLook(tab: ManagerSidebarOpened, panelTab: SidePanelTab | undefined): SidebarTabLook {
  if (tab === MANAGER_SIDEBAR_OPENED.PINNED) {
    return { label: MANAGER_VIEW_WORDS[MANAGER_VIEW.CHAT_PINS], icon: <GLYPH.PIN /> };
  }

  if (tab === MANAGER_SIDEBAR_OPENED.THREAD || panelTab === undefined) {
    return { label: TAB_WORDS.THREAD, icon: <GLYPH.COMMENT /> };
  }

  return { label: untitledStripTab(panelTab), icon: tabLook(stripTabLook(panelTab, {})).icon };
}

export function ManagerSidebar({
  face,
  name,
  sidebar,
  needsYou,
  panelTab,
  actions,
  bodies,
  onCloseThread,
  onClosePanelTab,
}: {
  face: React.ComponentProps<typeof ManagerGlyph>["face"] | undefined;
  name: string;
  sidebar: ManagerSidebarControl;
  needsYou: number;
  panelTab: SidePanelTab | undefined;
  actions: ReactNode;
  bodies: ManagerSidebarBodies;
  onCloseThread: () => void;
  onClosePanelTab: () => void;
}): React.JSX.Element {
  const ids = useId();
  const { tab, opened, onChoose } = sidebar;
  const panelId = `${ids}panel`;

  const wiring = (each: ManagerSidebarShown) => ({
    id: `${ids}tab-${each}`,
    controls: each === tab ? panelId : undefined,
    selected: each === tab,
    onSelect: () => onChoose(each),
  });

  const close = {
    [MANAGER_SIDEBAR_OPENED.PINNED]: () => sidebar.leave(MANAGER_SIDEBAR_OPENED.PINNED),
    [MANAGER_SIDEBAR_OPENED.THREAD]: onCloseThread,
    [MANAGER_SIDEBAR_OPENED.PANEL]: onClosePanelTab,
  } as const satisfies Record<ManagerSidebarOpened, () => void>;

  return (
    <aside className="manager-sidebar flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Panel">
      <PaneBar
        size={PANE_BAR_SIZE.HEAD}
        mark={
          face === undefined ? undefined : (
            <span className="flex pe-tight-gap">
              <ManagerGlyph face={face} status={undefined} />
            </span>
          )
        }
        title={name}
        titleReplayMasked
        actions={actions}
      />
      <div className="manager-sidebar-tabs @container flex min-w-0 flex-none items-center border-b border-border px-list-inset">
        <TabStrip label="Panel">
          {FIXED_TABS.map((each) => (
            <Tab
              key={each}
              {...wiring(each)}
              label={MANAGER_SIDEBAR_LOOK[each].label}
              detail={
                each === MANAGER_SIDEBAR_TAB.INBOX && needsYou > 0 ? String(needsYou) : undefined
              }
            />
          ))}
          {opened.map((each) => (
            <Tab
              key={each}
              {...wiring(each)}
              {...openedLook(each, panelTab)}
              labelReplayMasked={each === MANAGER_SIDEBAR_OPENED.PANEL}
              onClose={close[each]}
            />
          ))}
        </TabStrip>
      </div>
      <Fill id={panelId} role="tabpanel" aria-labelledby={`${ids}tab-${tab}`}>
        {bodies[tab]()}
      </Fill>
    </aside>
  );
}
