import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import { integrationNamed } from "@repo/features/integration-search";
import { INTEGRATION_PROVIDER_LIST, INTEGRATION_PURPOSE } from "@repo/features/integration-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { SURFACE_KIND } from "@repo/features/surface-open";
import type { Workspace } from "@repo/features/workspace-wire";
import { WARM_VIEW } from "@repo/host/warm-view";
import { SETTINGS_VIEW_COUNTED_AS } from "@repo/settings";
import {
  isRepositorySubPage,
  SETTINGS_PAGE_GROUP,
  SETTINGS_PAGE_GROUP_HEADING,
  SETTINGS_VIEW,
  type SettingsPageGroup,
  type SettingsView,
  settingsSubTitle,
} from "@repo/settings/settings-views";
import { APP_COMMAND, commandKeys } from "@repo/settings/shortcuts";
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
  PROVIDER_MARK_SIZE,
  ProviderMark,
  ResizeEdge,
  ScrollArea,
  SettingsPage,
  SettingsRowsLookProvider,
  Stack,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  TOOLBAR_LOOK,
  useMenu,
  useRovingKeys,
} from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { appPlatform } from "../app-platform.js";
import { CallCardDock } from "../call/standing-call.js";
import { useListEdge, useScreenRef, useScreenSplit } from "../column-split.js";
import { LinkWorkspaceProvider, useLinkItems, useOpenInTab } from "../copy-link-item.js";
import { useEarlyAccessFeatures } from "../feature-flags.js";
import { PlaceholderScope } from "../placeholder-scope.js";
import type { NavigationHistory, WindowHistory } from "../places/window-history.js";
import { revealWithin, scrollerOf } from "../scroll-within.js";
import { settingsPageOf, shownSettingsPageGroups } from "../settings/pages.js";
import { SettingsPanel, type SettingsPanelProps } from "../settings/settings-panel.js";
import { settingsRowsInput, shownWorkspace } from "../settings/settings-rows.js";
import { useUsagePreload } from "../settings/usage-page.js";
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
import { FIRST_DRAW } from "../surface-open-span.js";
import { useSurfaceOpenSpan } from "../use-surface-open-span.js";
import { type PressIntent, warmedOnIntent } from "../view-warming.js";
import { ActionMenu } from "./action-menu.js";
import { awayPlaceOf } from "./back-place.js";
import { HistoryButtons } from "./desktop-sidebar.js";
import { useNarrowFocus } from "./narrow-focus.js";
import { OfflineMark, OfflineStrip } from "./offline-mark.js";
import { PhoneHead } from "./phone-head.js";
import { PAGE_ACTIONS, PhoneSettingsHome } from "./phone-settings.js";
import { PLACE_LIST_TITLE, PLACE_PAGE } from "./place-columns.js";
import { SettingsClose, settingsLook, settingsRowsLook } from "./settings-sheet.js";
import type { SidebarCollapse } from "./sidebar-collapse.js";
import { WorkspaceTile } from "./workspace-tile.js";

const SETTINGS_LIST = "Settings";

const SETTINGS_PLACE = "settings";

const SETTINGS_SURFACES = [SURFACE_KIND.SETTINGS] as const;

const SETTINGS_EXIT_PLACE = "tasks";

export interface SettingsStep {
  readonly listed: boolean;
  readonly onList: () => void;
}

function SettingsPageRow({
  view,
  current,
  onOpen,
  intent,
}: {
  view: SettingsView;
  current: boolean;
  onOpen: () => void;
  intent: PressIntent | undefined;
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
        {...intent}
        onClick={onOpen}
        onOpenInTab={openInTab}
        contextMenu={links.length === 0 ? undefined : menu.contextMenu()}
      >
        {page.title}
      </NavItem>
      {menu.drawn === undefined || links.length === 0 ? null : (
        <ActionMenu label={PAGE_ACTIONS} menu={menu.drawn} groups={[links]} onClose={menu.close} />
      )}
    </li>
  );
}

type SettingsHistory = NavigationHistory & Pick<WindowHistory, "away">;

function ListBack({ onList }: { onList: () => void }): React.JSX.Element {
  return (
    <BackButton
      label={SETTINGS_LIST}
      place={SETTINGS_PLACE}
      onBack={onList}
      keys={commandKeys(APP_COMMAND.BACK)}
    />
  );
}

function PageBack({ view, onBack }: { view: SettingsView; onBack: () => void }): React.JSX.Element {
  const { title } = settingsPageOf(view);

  return (
    <BackButton label={title} place={title} onBack={onBack} keys={commandKeys(APP_COMMAND.BACK)} />
  );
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
  if (room === SHELL_ROOM.NARROW) {
    return (
      <PhoneHead
        place="settings-pages"
        start={null}
        title={SETTINGS_LIST}
        end={<SettingsClose onClose={onExit} />}
      />
    );
  }

  return (
    <>
      <div className="desktop-drag-strip" />
      <HistoryButtons history={history} room={room} />
      <div className="title-bar-controls">
        <OfflineMark />
      </div>
      <BackButton
        look={BACK_BUTTON_LOOK.COLUMN}
        label="Back"
        place={awayPlaceOf(history.away, SETTINGS_EXIT_PLACE)}
        keys={commandKeys(APP_COMMAND.EXIT_SETTINGS)}
        onBack={onExit}
      />
      <Text
        as={TEXT_ELEMENT.DIV}
        variant={TEXT_VARIANT.TITLE}
        className={`settings-pages-title ${PLACE_LIST_TITLE}`}
      >
        {SETTINGS_LIST}
      </Text>
    </>
  );
}

function PageGroup({
  group,
  listed,
  children,
}: {
  group: SettingsPageGroup;
  listed: Workspace | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const workspace = group === SETTINGS_PAGE_GROUP.WORKSPACE ? listed : undefined;
  const heading = SETTINGS_PAGE_GROUP_HEADING[group];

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
        label={workspace === undefined ? heading : <ReplayPrivate>{workspace.name}</ReplayPrivate>}
        glyph={
          workspace === undefined ? undefined : (
            <ReplayPrivate>
              <WorkspaceTile workspace={workspace} />
            </ReplayPrivate>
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
  onExit,
}: {
  sidebar: SidebarCollapse;
  room: ShellRoom;
  step: SettingsStep;
  history: SettingsHistory;
  settings: SettingsPanelProps;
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

  const app =
    settings.view === SETTINGS_VIEW.CONNECTED_ACCOUNTS
      ? INTEGRATION_PROVIDER_LIST.find((each) => each === sub)
      : undefined;

  const named =
    sub === undefined && settings.view === SETTINGS_VIEW.WORKSPACE && listed !== undefined;

  const masked = named || (sub !== undefined && isRepositorySubPage(sub));
  const title = sub !== undefined ? settingsSubTitle(sub) : named ? listed.name : shown.title;
  const preloadUsage = useUsagePreload(listed);

  const intentOf = (view: SettingsView): PressIntent | undefined => {
    if (listed === undefined) return undefined;

    return view === SETTINGS_VIEW.USAGE
      ? { onPointerEnter: preloadUsage }
      : warmedOnIntent({ kind: WARM_VIEW.SETTINGS, page: view, workspaceId: listed.id });
  };

  const { data: features } = useEarlyAccessFeatures();
  const rows = settingsRowsInput({ ...settings, features });

  const split = useScreenSplit(room);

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

    settings.onViewChange(entry.page, entry.sub);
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

  const groups = shownSettingsPageGroups(settings.capabilities);
  const look = settingsLook(room, history.away !== undefined);
  const edge = useListEdge(sidebar);
  const hidden = hiddenColumns(split.columns, step.listed);
  const screen = useScreenRef(useNarrowFocus(split.columns, step.listed), split.ref);
  const onList = split.single ? step.onList : undefined;

  useSurfaceOpenSpan({
    kind: SURFACE_KIND.SETTINGS,
    subject: hidden.item ? SETTINGS_PLACE : (sub ?? settings.view),
    shown: true,
    first: rows === undefined ? undefined : FIRST_DRAW.STORED,
    rows: 1,
  });

  const pageSearched =
    settings.view === SETTINGS_VIEW.CONNECTED_ACCOUNTS &&
    settings.account.status === ACCOUNT_STATUS.SIGNED_IN &&
    !hidden.item;

  return (
    <div
      ref={screen}
      className={`desktop-settings ${look.split}`}
      data-single={String(split.single)}
    >
      <nav
        className={`settings-pages ${look.list}`}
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
                {search ? (
                  <SettingsSearchResults
                    search={search}
                    listId={listId}
                    active={active}
                    shown={settings.view}
                    onOpen={choose}
                  />
                ) : room === SHELL_ROOM.NARROW ? (
                  <PhoneSettingsHome
                    account={settings.account}
                    listed={listed}
                    groups={groups}
                    doors={{ onOpen: open, intentOf }}
                  />
                ) : (
                  groups.map(({ group, pages }) => (
                    <PageGroup key={group} group={group} listed={listed}>
                      <Stack as={LAYOUT_ELEMENT.UL} gap={GAP.ROW}>
                        {pages.map((view) => (
                          <SettingsPageRow
                            key={view}
                            view={view}
                            current={view === settings.view}
                            onOpen={() => open(view)}
                            intent={intentOf(view)}
                          />
                        ))}
                      </Stack>
                    </PageGroup>
                  ))
                )}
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
          title={title}
          mark={
            app === undefined ? undefined : (
              <ProviderMark provider={app} size={PROVIDER_MARK_SIZE.TILE} />
            )
          }
          titleReplayMasked={masked}
          description={
            app !== undefined
              ? INTEGRATION_PURPOSE[app]
              : sub === undefined && settings.view === SETTINGS_VIEW.CONNECTED_ACCOUNTS
                ? "Apps your agents can use."
                : undefined
          }
          lead={
            sub !== undefined && onSubChange !== undefined ? (
              <PageBack view={settings.view} onBack={() => onSubChange(undefined)} />
            ) : onList === undefined ? undefined : (
              <ListBack onList={onList} />
            )
          }
          look={onList === undefined ? TOOLBAR_LOOK.WINDOW : TOOLBAR_LOOK.PHONE}
        >
          <SettingsRowsLookProvider value={settingsRowsLook(room)}>
            <PlaceholderScope surfaces={SETTINGS_SURFACES}>
              <SettingsPanel
                {...settings}
                integrationsFilter={{
                  query: integrationsQuery,
                  onQueryChange: setIntegrationsQuery,
                }}
              />
            </PlaceholderScope>
          </SettingsRowsLookProvider>
        </SettingsPage>
      </section>
    </div>
  );
}
