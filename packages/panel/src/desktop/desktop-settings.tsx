import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import { integrationNamed } from "@repo/features/integration-search";
import { INTEGRATION_NAME, INTEGRATION_PROVIDER_LIST } from "@repo/features/integration-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { Workspace } from "@repo/features/workspace-wire";
import { type HostCapability, NO_EXPERIMENTS, SETTINGS_VIEW_COUNTED_AS } from "@repo/settings";
import {
  SETTINGS_PAGE_GROUP,
  SETTINGS_VIEW,
  type SettingsPageGroup,
  type SettingsView,
  settingsSubNamed,
} from "@repo/settings/settings-views";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BACK_BUTTON_LOOK,
  BackButton,
  CALL_CARD_SURFACE,
  Fill,
  GAP,
  GroupHeader,
  LAYOUT_ELEMENT,
  NAV_CURRENT,
  NavItem,
  ResizeEdge,
  ScrollArea,
  SETTINGS_PAGE_WIDTH,
  SettingsPage,
  type SettingsPageWidth,
  Stack,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  TOOLBAR_LOOK,
  useMenu,
  useRovingKeys,
} from "@repo/ui";
import { ReplayMask, ReplayUnmask } from "@repo/ui/session-replay-marks";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import { useBillingShown } from "../billing.js";
import { CallCardDock } from "../call/standing-call.js";
import { useListEdge, useScreenRef, useScreenSplit } from "../column-split.js";
import { LinkWorkspaceProvider, useLinkItems, useOpenInTab } from "../copy-link-item.js";
import { SettingsPageLink } from "../open-settings.js";
import type { NavigationHistory, WindowHistory } from "../places/window-history.js";
import { revealWithin, scrollerOf } from "../scroll-within.js";
import {
  settingsGroupHeadingOf,
  settingsPageOf,
  shownSettingsPageGroups,
} from "../settings/pages.js";
import { pageResetControl } from "../settings/reset.js";
import { SettingsPanel, type SettingsPanelProps } from "../settings/settings-panel.js";
import { experimentsShown, settingsRowsInput, shownWorkspace } from "../settings/settings-rows.js";
import { useUsagePreload } from "../settings/usage-page.js";
import { useSettingsWrites } from "../settings/writes.js";
import {
  bestSettingsStop,
  landOnSettingsRow,
  SettingsSearchField,
  SettingsSearchResults,
  type SettingsSearchStop,
  searchSettings,
  settingsSearchCorpus,
  settingsSearchStopId,
  settingsSearchStops,
} from "../settings-search.js";
import { hiddenColumns, SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { selectStoredExperimentChoices, useAppStateSlice } from "../use-app-state.js";
import { ActionMenu } from "./action-menu.js";
import { awayPlaceOf } from "./back-place.js";
import { HistoryButtons } from "./desktop-sidebar.js";
import { useNarrowFocus } from "./narrow-focus.js";
import { OfflineMark, OfflineStrip } from "./offline-mark.js";
import { PhoneHead } from "./phone-head.js";
import { PLACE_LIST, PLACE_LIST_TITLE, PLACE_PAGE, PLACE_SPLIT } from "./place-columns.js";
import type { SidebarCollapse } from "./sidebar-collapse.js";
import { WorkspaceTile } from "./workspace-tile.js";

const SETTINGS_LIST = "Settings";

const SETTINGS_PLACE = "settings";

const SETTINGS_EXIT_PLACE = "tasks";

export interface SettingsStep {
  readonly listed: boolean;
  readonly onList: () => void;
}

function pageDescription(view: SettingsView): ReactNode {
  switch (view) {
    case SETTINGS_VIEW.AGENTS:
      return <ReplayUnmask>Plans and API keys are used in the order listed.</ReplayUnmask>;
    case SETTINGS_VIEW.CONNECTED_ACCOUNTS:
      return <ReplayUnmask>Apps your agents can use.</ReplayUnmask>;
    case SETTINGS_VIEW.HOSTS:
      return <ReplayUnmask>Macs and servers that run your agents and their commands.</ReplayUnmask>;
    case SETTINGS_VIEW.THIS_MAC:
      return (
        <ReplayUnmask>
          How {PRODUCT_NAME} runs on this Mac. What agents may do here is set on{" "}
          <SettingsPageLink page={SETTINGS_VIEW.HOSTS} />.
        </ReplayUnmask>
      );
    default:
      return undefined;
  }
}

function pageWidth(view: SettingsView): SettingsPageWidth {
  return view === SETTINGS_VIEW.MACHINES ? SETTINGS_PAGE_WIDTH.WIDE : SETTINGS_PAGE_WIDTH.MEASURE;
}

const PAGE_ACTIONS = "Settings page actions";

function SettingsPageRow({
  view,
  current,
  onOpen,
  onPreload,
}: {
  view: SettingsView;
  current: boolean;
  onOpen: () => void;
  onPreload: (() => void) | undefined;
}): React.JSX.Element {
  const page = settingsPageOf(view);
  const menu = useMenu(true);
  const links = useLinkItems()({ kind: LINK_DESTINATION.SETTINGS, page: view });
  const openInTab = useOpenInTab()({ kind: LINK_DESTINATION.SETTINGS, page: view });

  return (
    <li>
      <NavItem
        icon={page.icon}
        current={current ? NAV_CURRENT.PAGE : undefined}
        roving
        onPointerEnter={onPreload}
        onClick={onOpen}
        onOpenInTab={openInTab}
        contextMenu={links.length === 0 ? undefined : menu.contextMenu()}
      >
        {page.title}
      </NavItem>
      {menu.drawn === undefined || links.length === 0 ? null : (
        <ActionMenu
          label={PAGE_ACTIONS}
          menu={menu.drawn}
          groups={[links]}
          replayUnmasked
          onClose={menu.close}
        />
      )}
    </li>
  );
}

type SettingsHistory = NavigationHistory & Pick<WindowHistory, "away">;

function ListBack({ onList }: { onList: () => void }): React.JSX.Element {
  return <BackButton label={SETTINGS_LIST} place={SETTINGS_PLACE} onBack={onList} />;
}

function PageBack({ view, onBack }: { view: SettingsView; onBack: () => void }): React.JSX.Element {
  const { title } = settingsPageOf(view);

  return <BackButton label={title} place={title} onBack={onBack} />;
}

function ListHead({
  room,
  history,
  onExit,
}: {
  room: ShellRoom;
  history: SettingsHistory;
  onExit: () => void;
}): React.JSX.Element {
  const exit = (
    <BackButton
      look={room === SHELL_ROOM.NARROW ? BACK_BUTTON_LOOK.HEADER : BACK_BUTTON_LOOK.COLUMN}
      label="Back"
      place={awayPlaceOf(history.away, SETTINGS_EXIT_PLACE)}
      command={APP_COMMAND.EXIT_SETTINGS}
      onBack={onExit}
    />
  );

  if (room === SHELL_ROOM.NARROW) {
    return (
      <PhoneHead
        place="settings-pages"
        start={exit}
        title={SETTINGS_LIST}
        titleReplayUnmasked
        end={null}
      />
    );
  }

  return (
    <>
      <div className="desktop-drag-strip" />
      <HistoryButtons history={history} room={room} />
      <div className="title-bar-controls">
        <ReplayUnmask>
          <OfflineMark />
        </ReplayUnmask>
      </div>
      {exit}
      <Text
        as={TEXT_ELEMENT.DIV}
        variant={TEXT_VARIANT.TITLE}
        className={`settings-pages-title ${PLACE_LIST_TITLE}`}
      >
        <ReplayUnmask>{SETTINGS_LIST}</ReplayUnmask>
      </Text>
    </>
  );
}

function PageGroup({
  group,
  listed,
  capabilities,
  children,
}: {
  group: SettingsPageGroup;
  listed: Workspace | undefined;
  capabilities: readonly HostCapability[];
  children: ReactNode;
}): React.JSX.Element {
  const workspace = group === SETTINGS_PAGE_GROUP.WORKSPACE ? listed : undefined;
  const heading = settingsGroupHeadingOf(group, capabilities);

  if (workspace === undefined && heading === undefined) {
    return (
      <section className="settings-nav-group [.settings-nav-group+&]:mt-section-gap">
        {children}
      </section>
    );
  }

  return (
    <section className="settings-nav-group [.settings-nav-group+&]:mt-section-gap">
      <GroupHeader
        label={workspace === undefined ? heading : <ReplayMask>{workspace.name}</ReplayMask>}
        glyph={
          workspace === undefined ? undefined : (
            <ReplayMask>
              <WorkspaceTile workspace={workspace} />
            </ReplayMask>
          )
        }
      >
        {children}
      </GroupHeader>
    </section>
  );
}

export function DesktopSettings({
  sidebar,
  room,
  step,
  history,
  settings,
  tasks,
  onExit,
}: {
  sidebar: SidebarCollapse;
  room: ShellRoom;
  step: SettingsStep;
  history: SettingsHistory;
  settings: SettingsPanelProps;
  tasks: TasksControl;
  onExit: () => void;
}): React.JSX.Element {
  const [query, setQuery] = useState("");
  const [integrationsQuery, setIntegrationsQuery] = useState("");
  const [active, setActive] = useState(-1);
  const listId = useId();
  const page = useRef<HTMLElement>(null);
  const roving = useRovingKeys<HTMLDivElement>();

  if (integrationsQuery !== "" && settings.view !== SETTINGS_VIEW.CONNECTED_ACCOUNTS) {
    setIntegrationsQuery("");
  }

  useAppCommand(APP_COMMAND.EXIT_SETTINGS, onExit);
  const shown = settingsPageOf(settings.view);

  const listed =
    settings.account.status === ACCOUNT_STATUS.SIGNED_IN && settings.workspace
      ? shownWorkspace(settings.workspace)
      : undefined;

  const { sub, onSubChange } = settings;

  const named =
    sub === undefined && settings.view === SETTINGS_VIEW.WORKSPACE && listed !== undefined;

  const title = sub !== undefined ? INTEGRATION_NAME[sub] : named ? listed.name : shown.title;
  const writes = useSettingsWrites();
  const billing = useBillingShown(listed);
  const preloadUsage = useUsagePreload(listed);
  const rows = settingsRowsInput({ ...settings, billing });

  const experiments = experimentsShown(
    useAppStateSlice(selectStoredExperimentChoices) ?? NO_EXPERIMENTS,
    listed,
  );

  const split = useScreenSplit(room);

  const reset =
    sub !== undefined
      ? undefined
      : pageResetControl(
          settings.view,
          settings.settings,
          writes,
          rows,
          split.single ? title : undefined,
        );

  const search =
    rows && query !== "" ? searchSettings(settingsSearchCorpus(rows), query) : undefined;

  const stops = search ? settingsSearchStops(search) : [];

  const open = (view: SettingsView) => {
    appPlatform().recordSurfaceEvent(PRODUCT_SURFACE_EVENT.SETTINGS_VIEW_OPEN, {
      settings_view: SETTINGS_VIEW_COUNTED_AS[view],
    });
    settings.onViewChange(view);
  };

  const changeQuery = (next: string) => {
    setQuery(next);
    setActive(-1);
  };

  const landing = useRef<() => void>(undefined);
  useEffect(() => () => landing.current?.(), []);

  const showStop = (stop: SettingsSearchStop, keyboard: boolean) => {
    landing.current?.();
    landing.current = undefined;
    const { entry } = stop;

    if (entry === undefined) {
      const heading = page.current?.querySelector<HTMLElement>("h1");

      if (stop.page === settings.view && heading) scrollerOf(heading)?.scrollTo({ top: 0 });
      settings.onViewChange(stop.page);

      return;
    }

    const provider = INTEGRATION_PROVIDER_LIST.find((each) => each === entry.id);

    if (entry.page === SETTINGS_VIEW.CONNECTED_ACCOUNTS && provider) {
      setIntegrationsQuery(integrationNamed(provider, query) ? query : "");
    }

    settings.onViewChange(entry.page, settingsSubNamed(entry.page, entry.id));
    landing.current = landOnSettingsRow(entry.id, keyboard);
  };

  const stepTo = (index: number) => {
    const stop = stops[index];

    if (stop === undefined) return;
    setActive(index);
    const row = document.getElementById(settingsSearchStopId(listId, index));
    const lines = row === null ? undefined : scrollerOf(row);

    if (row !== null && lines !== undefined) revealWithin(lines, row);

    if (!split.single) showStop(stop, false);
  };

  const choose = (index: number) => {
    const at = index < 0 && search ? bestSettingsStop(search) : index;
    const stop = stops[at];

    if (stop === undefined) return;
    setActive(at);
    showStop(stop, true);
  };

  const edge = useListEdge(sidebar);
  const hidden = hiddenColumns(split.columns, step.listed);
  const screen = useScreenRef(useNarrowFocus(split.columns, step.listed), split.ref);
  const onList = split.single ? step.onList : undefined;

  const pageSearched =
    settings.view === SETTINGS_VIEW.CONNECTED_ACCOUNTS &&
    settings.account.status === ACCOUNT_STATUS.SIGNED_IN &&
    !hidden.item;

  return (
    <div
      ref={screen}
      className={`desktop-settings ${PLACE_SPLIT}`}
      data-single={String(split.single)}
    >
      <nav
        className={`settings-pages ${PLACE_LIST}`}
        aria-label="Settings pages"
        hidden={hidden.list}
      >
        <ListHead room={room} history={history} onExit={onExit} />
        <SettingsSearchField
          find={!pageSearched}
          onFind={hidden.list ? step.onList : undefined}
          query={query}
          onQueryChange={changeQuery}
          results={{
            count: stops.length,
            active,
            listId,
            activeId: active < 0 ? undefined : settingsSearchStopId(listId, active),
            onStep: stepTo,
            onChoose: choose,
          }}
        />
        <LinkWorkspaceProvider value={listed?.slug ?? listed?.id}>
          <Fill className="sidebar-section -my-ring-reach -ms-ring-reach -me-column-inset">
            <ScrollArea>
              <div
                className="sidebar-section-body flex min-h-full flex-col p-ring-reach pe-column-inset"
                {...roving}
              >
                <ReplayUnmask>
                  {search ? (
                    <SettingsSearchResults
                      search={search}
                      listId={listId}
                      active={active}
                      shown={settings.view}
                      onOpen={choose}
                    />
                  ) : (
                    shownSettingsPageGroups(settings.capabilities, experiments, billing).map(
                      ({ group, pages }) => (
                        <PageGroup
                          key={group}
                          group={group}
                          listed={listed}
                          capabilities={settings.capabilities}
                        >
                          <Stack as={LAYOUT_ELEMENT.UL} gap={GAP.ROW}>
                            {pages.map((view) => (
                              <SettingsPageRow
                                key={view}
                                view={view}
                                current={view === settings.view}
                                onOpen={() => open(view)}
                                onPreload={view === SETTINGS_VIEW.USAGE ? preloadUsage : undefined}
                              />
                            ))}
                          </Stack>
                        </PageGroup>
                      ),
                    )
                  )}
                </ReplayUnmask>
              </div>
            </ScrollArea>
          </Fill>
        </LinkWorkspaceProvider>
        <CallCardDock docked surface={CALL_CARD_SURFACE.SIDEBAR} />
        {split.single ? null : <ResizeEdge edge={edge} />}
      </nav>
      <section
        ref={page}
        className={`settings-page ${PLACE_PAGE}`}
        aria-label={title}
        hidden={hidden.item}
      >
        {onList === undefined ? null : <OfflineStrip />}
        <SettingsPage
          key={sub ?? settings.view}
          subject={sub ?? settings.view}
          title={
            onList === undefined ? (
              <ReplayUnmask>{named ? <ReplayMask>{title}</ReplayMask> : title}</ReplayUnmask>
            ) : (
              title
            )
          }
          titleReplayUnmasked={!named}
          description={sub === undefined ? pageDescription(settings.view) : undefined}
          actions={reset}
          lead={
            sub !== undefined && onSubChange !== undefined ? (
              <PageBack view={settings.view} onBack={() => onSubChange(undefined)} />
            ) : onList === undefined ? undefined : (
              <ListBack onList={onList} />
            )
          }
          look={onList === undefined ? TOOLBAR_LOOK.WINDOW : TOOLBAR_LOOK.PHONE}
          width={pageWidth(settings.view)}
        >
          <SettingsPanel
            {...settings}
            integrationsFilter={{ query: integrationsQuery, onQueryChange: setIntegrationsQuery }}
            tasks={tasks}
          />
        </SettingsPage>
      </section>
    </div>
  );
}
