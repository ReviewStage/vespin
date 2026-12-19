import type { ListedAgent } from "@repo/features/agent-wire";
import { firingMark } from "@repo/features/automation-firing-mark";
import { automationRunStanding, automationTriggerText } from "@repo/features/automation-list-model";
import type { AutomationSummary } from "@repo/features/automation-wire";
import { AUTOMATION_PHONE_WORDS, automationLastRunWords } from "@repo/features/automation-words";
import {
  holderTask,
  type InboxAnyHolder,
  type InboxListed,
  READING_INBOX,
  SEARCHING_OLDER_INBOX,
} from "@repo/features/inbox-list-model";
import {
  IOS_TAB,
  iosAgentRoute,
  iosAppRouteOf,
  iosMessageHitRoute,
  iosRouteOnTab,
  iosTabOfGroup,
} from "@repo/features/ios-app-links";
import type { LaterThread } from "@repo/features/later-model";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { MESSAGE_HIT_WORDS } from "@repo/features/message-search-model";
import { MESSAGE_SEARCH_SORT, type MessageSearchSort } from "@repo/features/message-search-query";
import {
  SEARCH_FOUND_KIND,
  SEARCH_FOUND_TITLE,
  SEARCH_SCOPE,
  SEARCH_SCOPE_TITLE,
  SEARCH_SECTION,
  SEARCH_TYPE_WORDS,
  type SearchScope,
  type SearchSection,
  SHOW_ALL,
  scopedFound,
  searchMessagesForWords,
  searchPlaceholder,
  searchTallyWords,
  sectionScope,
  showAllHeard,
  shownOfWords,
} from "@repo/features/search-found-model";
import {
  GO_TO,
  GO_TO_TITLE,
  GO_TO_WORDS,
  type GoTo,
  goToCommandLabel,
  goToShown,
} from "@repo/features/search-go-to-model";
import { RECENT_WORDS } from "@repo/features/search-recent-model";
import { searchTokens } from "@repo/features/search-tokens";
import type { TaskSummary } from "@repo/features/task-wire";
import { loadingWords, NO_RESULTS_HINT, noResultsForWords } from "@repo/features/words";
import { MEMBER_WORDS, WORKSPACE_READ_FAILED } from "@repo/features/workspace-settings-words";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import type { SettingsView } from "@repo/settings/settings-views";
import {
  AUTOMATION_ROW_LOOK,
  AutomationRow,
  EmptyState,
  firingLook,
  GLYPH,
  type Glyph,
  LIST_LOOK,
  LinkRow,
  ListColumn,
  type ListFilter,
  type ListFilters,
  ListSection,
  MEMBER_ROW_LOOK,
  MemberRow,
  type MemberRowLook,
  PartedSections,
  RowForEach,
  RowList,
  type RowSubmenu,
  Screen,
  SECTION_LOOK,
  useSideRail,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import {
  type Href,
  type NativeStackNavigationProp,
  Stack,
  useFocusEffect,
  useIsFocused,
  useLocalSearchParams,
  useNavigation,
  useRouter,
  useSegments,
} from "expo-router";
import {
  createContext,
  type ReactNode,
  startTransition,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useRef,
  useState,
} from "react";
import { FaceAsking } from "../agents/face-ask.js";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { AUTOMATIONS_ROUTE, automationRoute } from "../automations/automation-routes.js";
import { useLaunchSettled } from "../host/host-provider.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { useHeldRoute, useOnTabHeld } from "../inbox/use-held-route.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { useLater } from "../later/use-later.js";
import { useMemberPictures } from "../member-pictures.js";
import { DETAIL_ROOT } from "../menu-commands/window-back.js";
import { lowerKeyboard } from "../native-interactions-module.js";
import { useAfterPushTransition, usePushStood } from "../push-stood.js";
import { forgetRecentOpened } from "../search/recent-opened.js";
import {
  type SearchFound,
  type SearchRecentRow,
  useSearchFound,
  useSearchRecent,
} from "../search/use-search.js";
import { focusRetryTimer, SEARCH_FOCUS_PARAM, useRefilledSearchField } from "../search-field.js";
import { SettingsBarButton, useOpenSettings, useRailSwitcher } from "../settings-button.js";
import { phonePage, phonePageTitle, useFoundSettingsPages } from "../settings-pages.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { showPickedPage, TabColumns, useListOverEmptyPage } from "../split-columns.js";
import { OwnTabContext, tabGroupOf, useOnTab, useOwnTab } from "../tab-route.js";
import { type TasksListing, useListingAsks, useTasksWorkspace } from "../tasks/use-tasks.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import { useDetailColumnBar, useSplitBuild } from "./app-sidebar.js";
import { InboxItemRow, InboxItemRows } from "./inbox-screens.js";
import { MessageHitSections, useSearchFilters } from "./message-search-rows.js";
import {
  type AgentAsking,
  MANAGER_ROW_AMONG,
  ManagerTaskRow,
  StatusQuestionAsk,
  TaskAgentRow,
  TaskListRow,
  TaskRows,
  useAgentRowAsk,
  useTaskRowDoors,
} from "./task-screens.js";

const SEARCH_TITLE = "Search";

const READING_TASKS = loadingWords("your tasks");

const READING_RECENT = loadingWords("your recent places");

const READING_PEOPLE = loadingWords("the members");

const READING_AUTOMATIONS = loadingWords("the automations");

const READING_AGENTS = loadingWords("the agents");

const READING_SETTINGS = loadingWords("settings");

const READING_MESSAGES = loadingWords("the messages");

const SETTINGS_SEARCHED: ReadonlySet<SearchScope> = new Set([
  SEARCH_SCOPE.ALL,
  SEARCH_SCOPE.SETTINGS,
]);

const MESSAGES_SEARCHED: ReadonlySet<SearchScope> = new Set([
  SEARCH_SCOPE.ALL,
  SEARCH_SCOPE.MESSAGES,
]);

const DETAIL_BEFORE_TYPED = {
  TITLE: "Search",
  DESCRIPTION: "Tasks, threads, messages, agents, people, and automations you find open here.",
} as const;

const DETAIL_NONE_PICKED = {
  TITLE: "No result selected",
  DESCRIPTION: "Pick a result to open it here, beside the results.",
} as const;

const SEARCH_ROOT_ROUTE = iosRouteOnTab("/search", IOS_TAB.SEARCH);

const SEARCH_STAGE = {
  TYPING: "typing",
  RESULTS: "results",
} as const;

type SearchStage = (typeof SEARCH_STAGE)[keyof typeof SEARCH_STAGE];

const SCOPES: readonly SearchScope[] = Object.values(SEARCH_SCOPE);

const SCOPES_WITHOUT_INBOX = SCOPES.filter((each) => each !== SEARCH_SCOPE.INBOX);

const GO_TO_PLACES: readonly GoTo[] = Object.values(GO_TO);

const GO_TO_GLYPH = {
  [GO_TO.AUTOMATIONS]: GLYPH.AUTOMATION,
  [GO_TO.SETTINGS]: GLYPH.SETTINGS,
} as const satisfies Record<GoTo, Glyph>;

function taskRoute(task: TaskSummary): string | undefined {
  return iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: task.id });
}

function threadRoute({ holder, item }: InboxListed<InboxAnyHolder>): string | undefined {
  return iosAppRouteOf({
    kind: LINK_DESTINATION.INBOX_ITEM,
    taskId: holderTask(holder)?.id,
    itemId: item.id,
  });
}

function foundRoutes(
  found: Pick<SearchFound, "tasks" | "inbox" | "agents" | "people" | "automations"> & {
    readonly messages?: SearchFound["messages"] | undefined;
  },
): ReadonlyMap<string, string | undefined> {
  return new Map([
    ...(found.messages ?? []).map(
      ({ hit, opening }) => [hit.id, iosMessageHitRoute(opening)] as const,
    ),
    ...found.tasks.map((task) => [task.id, taskRoute(task)] as const),
    ...found.inbox.map((listed) => [listed.item.id, threadRoute(listed)] as const),
    ...found.agents.map(({ agent }) => [agent.id, iosAgentRoute(agent.id)] as const),
    ...found.people.map(
      (member) =>
        [
          member.userId,
          iosAppRouteOf({ kind: LINK_DESTINATION.PERSON, userId: member.userId }),
        ] as const,
    ),
    ...found.automations.map(
      (automation) => [automation.id, automationRoute(automation.id)] as const,
    ),
  ]);
}

function recentRoute(recent: SearchRecentRow): string | undefined {
  switch (recent.kind) {
    case SEARCH_FOUND_KIND.TASKS:
      return taskRoute(recent.row);
    case SEARCH_FOUND_KIND.INBOX:
      return threadRoute(recent.row);
    case SEARCH_FOUND_KIND.AGENTS:
      return iosAgentRoute(recent.id);
  }
}

type SearchPicked = {
  readonly picked: string | undefined;
  readonly pick: (id: string | undefined) => void;
};

type SearchRootNavigation = NativeStackNavigationProp<Record<string, undefined>>;

let searchRoot: SearchRootNavigation | null = null;

type PendingPick = {
  readonly root: SearchRootNavigation;
  readonly stop: () => void;
  readonly route: string;
  readonly kept: () => void;
};

let pendingPick: PendingPick | null = null;

function dropStalePick(root: SearchRootNavigation | null): void {
  if (pendingPick === null || pendingPick.root === root) return;

  pendingPick.stop();
  pendingPick = null;
}

function detailRootHref(route: string): Href {
  const [pathname = route, query = ""] = route.split("?");
  const params = Object.fromEntries(new URLSearchParams(query));

  return { pathname, params: { ...params, [DETAIL_ROOT.PARAM]: DETAIL_ROOT.ROOT } };
}

function openBeside(router: ReturnType<typeof useRouter>, route: string, kept: () => void): void {
  const root = searchRoot;
  const pages = (root?.getState().routes.length ?? 1) - 1;

  dropStalePick(root);
  kept();

  if (pendingPick !== null) {
    pendingPick = { ...pendingPick, route, kept };
  } else if (root === null || pages === 0) {
    router.push(detailRootHref(route));
  } else if (pages === 1) {
    router.replace(detailRootHref(route));
  } else {
    const stop = root.addListener("transitionEnd", (event) => {
      if (event.data.closing) return;
      stop();
      const latest = pendingPick;
      pendingPick = null;

      if (latest === null) return;
      router.push(detailRootHref(latest.route));
      latest.kept();
    });

    pendingPick = { root, stop, route, kept };
    router.dismissTo(SEARCH_ROOT_ROUTE);
  }
}

type SearchOpens = {
  readonly leave?: (() => void) | undefined;
  readonly beside?: SearchPicked | undefined;
};

function useOpenPicked(
  routes: ReadonlyMap<string, string | undefined>,
  { leave, beside }: SearchOpens,
): (id: string) => void {
  const router = useRouter();
  const onTab = useOnTabHeld();
  const heldRoute = useHeldRoute();

  return (id) => {
    lowerKeyboard();
    const route = routes.get(id);

    if (route === undefined) return;

    if (beside !== undefined) {
      openBeside(router, iosRouteOnTab(heldRoute(route), IOS_TAB.SEARCH), () => beside.pick(id));
      showPickedPage();

      return;
    }

    if (leave === undefined) return router.push(detailRootHref(onTab(route)));

    leave();
    router.push(onTab(route));
  };
}

function useGoTo(leave: (() => void) | undefined) {
  const router = useRouter();
  const onTab = useOnTab();
  const openSettings = useOpenSettings();

  const go = (place: GoTo) => {
    lowerKeyboard();

    switch (place) {
      case GO_TO.AUTOMATIONS:
        leave?.();
        router.navigate(
          APP_SIDEBAR ? iosRouteOnTab(AUTOMATIONS_ROUTE, undefined) : onTab(AUTOMATIONS_ROUTE),
        );

        return;
      case GO_TO.SETTINGS:
        openSettings();

        return;
    }
  };

  return { reached: GO_TO_PLACES, go };
}

const GO_TO_LOOK = {
  PLACES: "places",
  COMMANDS: "commands",
} as const;

type GoToLook = (typeof GO_TO_LOOK)[keyof typeof GO_TO_LOOK];

const GO_TO_LOOK_WORDS = {
  [GO_TO_LOOK.PLACES]: { title: GO_TO_WORDS.TITLE, label: (place: GoTo) => GO_TO_TITLE[place] },
  [GO_TO_LOOK.COMMANDS]: { title: GO_TO_WORDS.COMMANDS, label: goToCommandLabel },
} as const satisfies Record<
  GoToLook,
  { readonly title: string; readonly label: (place: GoTo) => string }
>;

function GoToSection({
  places,
  look,
  onGo,
}: {
  readonly places: readonly GoTo[];
  readonly look: GoToLook;
  readonly onGo: (place: GoTo) => void;
}) {
  if (places.length === 0) return null;

  const words = GO_TO_LOOK_WORDS[look];

  return (
    <ListSection title={words.title} look={SECTION_LOOK.GROUP}>
      {places.map((place) => (
        <LinkRow
          key={place}
          symbol={GO_TO_GLYPH[place]}
          label={words.label(place)}
          onPress={() => onGo(place)}
        />
      ))}
    </ListSection>
  );
}

function scopeReading(found: FoundHere, scope: SearchScope): string | undefined {
  switch (scope) {
    case SEARCH_SCOPE.PEOPLE:
      return found.peopleReading ? READING_PEOPLE : undefined;
    case SEARCH_SCOPE.AUTOMATIONS:
      return found.automationsReading ? READING_AUTOMATIONS : undefined;
    case SEARCH_SCOPE.INBOX:
      return found.inboxReading
        ? READING_INBOX
        : found.inboxSearching
          ? SEARCHING_OLDER_INBOX
          : undefined;
    case SEARCH_SCOPE.TASKS:
      return found.tasksReading ? READING_TASKS : undefined;
    case SEARCH_SCOPE.AGENTS:
      return found.agentsReading ? READING_AGENTS : undefined;
    case SEARCH_SCOPE.SETTINGS:
      return found.settingsReading ? READING_SETTINGS : undefined;
    case SEARCH_SCOPE.MESSAGES:
      return found.messagesReading ? READING_MESSAGES : undefined;
    case SEARCH_SCOPE.ALL:
      return found.inboxReading
        ? READING_INBOX
        : found.tasksReading
          ? READING_TASKS
          : found.agentsReading
            ? READING_AGENTS
            : found.inboxSearching
              ? SEARCHING_OLDER_INBOX
              : found.settingsReading
                ? READING_SETTINGS
                : found.messagesReading
                  ? READING_MESSAGES
                  : undefined;
  }
}

function scopeUnread(
  found: SearchFound,
  scope: SearchScope,
): { readonly title: string; readonly retry: () => void } | undefined {
  const people =
    found.peopleUnread === undefined
      ? undefined
      : { title: WORKSPACE_READ_FAILED.MEMBERS, retry: found.peopleUnread };

  const automations =
    found.automationsUnread === undefined
      ? undefined
      : { title: AUTOMATION_PHONE_WORDS.FAILED, retry: found.automationsUnread };

  const messages =
    found.messagesUnread === undefined
      ? undefined
      : { title: MESSAGE_HIT_WORDS.FAILED, retry: found.messagesUnread };

  switch (scope) {
    case SEARCH_SCOPE.PEOPLE:
      return people;
    case SEARCH_SCOPE.AUTOMATIONS:
      return automations;
    case SEARCH_SCOPE.MESSAGES:
      return messages;
    case SEARCH_SCOPE.ALL:
      return people ?? automations ?? messages;
    default:
      return undefined;
  }
}

function FoundAutomationRow({
  automation,
  beside,
  onOpen,
}: {
  readonly automation: AutomationSummary;
  readonly beside: boolean;
  readonly onOpen: () => void;
}) {
  return (
    <AutomationRow
      look={AUTOMATION_ROW_LOOK.LIST}
      id={beside ? automation.id : undefined}
      title={automation.name}
      line={automationTriggerText(automation.trigger, automation.repositories ?? [])}
      standing={automationRunStanding(automation.lastRun)}
      standingWords={automationLastRunWords(automation)}
      {...firingLook(firingMark(automation.trigger))}
      faded={!automation.enabled}
      onPress={onOpen}
    />
  );
}

function FoundSettingsRow({ view }: { readonly view: SettingsView }) {
  const openSettings = useOpenSettings();
  const page = phonePage(view);

  if (page === undefined) return null;

  return (
    <LinkRow
      symbol={page.symbol}
      label={phonePageTitle(view, page)}
      onPress={() => {
        lowerKeyboard();
        openSettings(page.route);
      }}
    />
  );
}

function FoundPersonRow({
  member,
  readerId,
  look,
  onOpen,
}: {
  readonly member: WorkspaceMember;
  readonly readerId: string | undefined;
  readonly look: MemberRowLook;
  readonly onOpen: () => void;
}) {
  return (
    <MemberRow
      look={look}
      id={look === MEMBER_ROW_LOOK.BESIDE ? member.userId : undefined}
      name={member.name}
      line={member.userId === readerId ? MEMBER_WORDS.YOU : member.email}
      picture={member.pictureUrl}
      onOpen={onOpen}
    />
  );
}

type FoundHere = SearchFound & {
  readonly settings: readonly SettingsView[];
  readonly settingsReading: boolean;
};

function useFoundHere(found: SearchFound, scope: SearchScope): FoundHere {
  const tokens = searchTokens(found.answered);
  const active = tokens.length > 0 && SETTINGS_SEARCHED.has(scope);
  const { groups, reading } = useFoundSettingsPages(tokens, active);
  const settings = active ? groups.flatMap(({ pages }) => pages) : [];

  return { ...found, settings, settingsReading: active && reading };
}

type SearchWords = {
  readonly query: string;
  readonly setQuery: (query: string) => void;
  readonly scope: SearchScope;
  readonly stage: SearchStage;
  readonly show: (scope: SearchScope) => void;
  readonly sort: MessageSearchSort;
  readonly setSort: (sort: MessageSearchSort) => void;
  readonly retype: (query: string) => void;
  readonly refilled: number;
};

function FoundList({
  found,
  query,
  scope,
  show,
  listing,
  onOpen,
  laterMenu,
  asking,
  picked,
  filters,
  empty,
  searchRow,
  after,
}: {
  readonly found: FoundHere;
  readonly query: string;
  readonly scope: SearchScope;
  readonly show: (scope: SearchScope) => void;
  readonly listing: TasksListing;
  readonly onOpen: (id: string) => void;
  readonly laterMenu: (item: LaterThread) => RowSubmenu;
  readonly asking: AgentAsking;
  readonly picked?: SearchPicked | undefined;
  readonly filters?: ListFilters | undefined;
  readonly empty?: ReactNode | undefined;
  readonly searchRow?: ReactNode | undefined;
  readonly after?: ReactNode | undefined;
}) {
  const { mark, resolve, refresh, refreshTasks } = useInboxActs();
  const pictureOf = useMemberPictures();
  const shown = scopedFound(found, scope);
  const titled = scope === SEARCH_SCOPE.ALL;

  const cut = (kind: SearchSection) => {
    const total = (found[kind] ?? []).length;
    const listed = (shown[kind] ?? []).length;
    const own = sectionScope(kind);

    if (listed >= total) return {};

    if (titled && own !== undefined) {
      return {
        more: { label: SHOW_ALL, heard: showAllHeard(kind, total), onPress: () => show(own) },
      };
    }

    return { footer: shownOfWords(listed, total) };
  };

  return (
    <RowList
      look={LIST_LOOK.PLAIN}
      searched={query}
      filters={filters}
      selected={picked?.picked}
      onSelect={onOpen}
      onRefresh={async () => {
        found.peopleUnread?.();
        found.automationsUnread?.();
        found.messagesUnread?.();
        await Promise.all([refresh(), refreshTasks()]);
      }}
      empty={empty}
    >
      <PartedSections>
        {searchRow}
        {shown.agents.length === 0 ? null : (
          <ListSection
            look={SECTION_LOOK.GROUP}
            title={titled ? SEARCH_FOUND_TITLE[SEARCH_FOUND_KIND.AGENTS] : undefined}
            count={found.agents.length}
            {...cut(SEARCH_SECTION.AGENTS)}
          >
            {shown.agents.map((line) => (
              <TaskAgentRow
                key={line.agent.id}
                line={line}
                task={
                  line.agent.taskId === null ? undefined : found.tasksById.get(line.agent.taskId)
                }
                named
                asking={asking}
              />
            ))}
          </ListSection>
        )}
        {shown.inbox.length === 0 ? null : (
          <ListSection
            look={SECTION_LOOK.GROUP}
            title={titled ? SEARCH_FOUND_TITLE[SEARCH_FOUND_KIND.INBOX] : undefined}
            count={found.inbox.length}
            {...cut(SEARCH_SECTION.INBOX)}
          >
            <InboxItemRows
              listed={shown.inbox}
              readerId={found.readerId}
              pictureOf={pictureOf}
              onMark={mark}
              laterMenu={laterMenu}
              onResolve={resolve}
            />
          </ListSection>
        )}
        {(shown.messages ?? []).length === 0 ? null : (
          <MessageHitSections
            hits={shown.messages ?? []}
            total={found.messages.length}
            titled={titled}
            title={SEARCH_FOUND_TITLE[SEARCH_SECTION.MESSAGES]}
            cut={cut(SEARCH_SECTION.MESSAGES)}
            workspaceName={listing.workspace?.name}
            pictureOf={pictureOf}
          />
        )}
        {shown.settings.length === 0 ? null : (
          <ListSection
            look={SECTION_LOOK.GROUP}
            title={titled ? SEARCH_FOUND_TITLE[SEARCH_SECTION.SETTINGS] : undefined}
            count={found.settings.length}
            {...cut(SEARCH_SECTION.SETTINGS)}
          >
            {shown.settings.map((view) => (
              <FoundSettingsRow key={view} view={view} />
            ))}
          </ListSection>
        )}
        {shown.automations.length === 0 ? null : (
          <ListSection
            look={SECTION_LOOK.GROUP}
            title={titled ? SEARCH_FOUND_TITLE[SEARCH_SECTION.AUTOMATIONS] : undefined}
            count={found.automations.length}
            {...cut(SEARCH_SECTION.AUTOMATIONS)}
          >
            {shown.automations.map((automation) => (
              <FoundAutomationRow
                key={automation.id}
                automation={automation}
                beside={picked !== undefined}
                onOpen={() => onOpen(automation.id)}
              />
            ))}
          </ListSection>
        )}
        {shown.tasks.length === 0 ? null : (
          <ListSection
            look={SECTION_LOOK.GROUP}
            title={titled ? SEARCH_FOUND_TITLE[SEARCH_FOUND_KIND.TASKS] : undefined}
            count={found.tasks.length}
            {...cut(SEARCH_SECTION.TASKS)}
          >
            <TaskRows tasks={shown.tasks} listing={listing} />
          </ListSection>
        )}
        {shown.people.length === 0 ? null : (
          <ListSection
            look={SECTION_LOOK.GROUP}
            title={titled ? SEARCH_FOUND_TITLE[SEARCH_SECTION.PEOPLE] : undefined}
            count={found.people.length}
            {...cut(SEARCH_SECTION.PEOPLE)}
          >
            {shown.people.map((member) => (
              <FoundPersonRow
                key={member.userId}
                member={member}
                readerId={found.readerId}
                look={picked === undefined ? MEMBER_ROW_LOOK.LIST : MEMBER_ROW_LOOK.BESIDE}
                onOpen={() => onOpen(member.userId)}
              />
            ))}
          </ListSection>
        )}
        {after}
      </PartedSections>
    </RowList>
  );
}

function useRecentScreen(opens: SearchOpens) {
  const recent = useSearchRecent();
  const { mark, resolve, refresh, refreshTasks } = useInboxActs();
  const pictureOf = useMemberPictures();
  const doors = useTaskRowDoors();
  const { listing, status, deletion } = useListingAsks(recent.listing, doors);
  const later = useLater();
  const asking = useAgentRowAsk();
  const managers = useWorkspaceManagers(recent.listing.workspace?.id);
  const goTo = useGoTo(opens.leave);

  const open = useOpenPicked(
    new Map([
      ...recent.rows.map((row) => [row.id, recentRoute(row)] as const),
      ...managers.map((agent) => [agent.id, iosAgentRoute(agent.id)] as const),
    ]),
    opens,
  );

  const results = (
    <RowList
      look={LIST_LOOK.PLAIN}
      selected={opens.beside?.picked}
      onSelect={open}
      onRefresh={async () => {
        await Promise.all([refresh(), refreshTasks()]);
      }}
    >
      <StartSections
        managers={managers}
        asking={asking}
        goTo={goTo}
        recent={
          recent.rows.length === 0 ? null : (
            <ListSection
              look={SECTION_LOOK.GROUP}
              title={RECENT_WORDS.TITLE}
              act={{
                label: RECENT_WORDS.CLEAR,
                heard: RECENT_WORDS.CLEAR_HEARD,
                onPress: forgetRecentOpened,
              }}
            >
              <RowForEach data={recent.rows} keyOf={(row) => row.id}>
                {(row) => {
                  switch (row.kind) {
                    case SEARCH_FOUND_KIND.TASKS:
                      return <TaskListRow task={row.row} listing={listing} keyed={false} />;
                    case SEARCH_FOUND_KIND.INBOX:
                      return (
                        <InboxItemRow
                          listed={row.row}
                          readerId={recent.readerId}
                          pictureOf={pictureOf}
                          onMark={mark}
                          laterMenu={later.threadMenu}
                          onResolve={resolve}
                        />
                      );
                    case SEARCH_FOUND_KIND.AGENTS:
                      return (
                        <TaskAgentRow
                          line={row.row}
                          task={
                            row.row.agent.taskId === null
                              ? undefined
                              : recent.tasksById.get(row.row.agent.taskId)
                          }
                          named
                          asking={asking}
                        />
                      );
                  }
                }}
              </RowForEach>
            </ListSection>
          )
        }
      />
    </RowList>
  );

  return { results, status, deletion, later };
}

function StartSections({
  managers,
  asking,
  goTo,
  recent,
}: {
  readonly managers: readonly ListedAgent[];
  readonly asking: AgentAsking;
  readonly goTo: ReturnType<typeof useGoTo>;
  readonly recent?: ReactNode;
}) {
  return (
    <PartedSections>
      {recent}
      {managers.length === 0 ? null : (
        <ListSection title={GO_TO_WORDS.MANAGERS} look={SECTION_LOOK.GROUP}>
          {managers.map((agent) => (
            <ManagerTaskRow
              key={agent.id}
              agent={agent}
              asking={asking}
              among={MANAGER_ROW_AMONG.MANAGERS}
            />
          ))}
        </ListSection>
      )}
      <GoToSection places={goTo.reached} look={GO_TO_LOOK.PLACES} onGo={goTo.go} />
    </PartedSections>
  );
}

function SearchStartList({ leave }: { readonly leave: (() => void) | undefined }) {
  const managers = useWorkspaceManagers(useTasksWorkspace()?.id);
  const asking = useAgentRowAsk();
  const goTo = useGoTo(leave);

  const open = useOpenPicked(
    new Map(managers.map((agent) => [agent.id, iosAgentRoute(agent.id)] as const)),
    { leave },
  );

  return (
    <Screen>
      <RowList look={LIST_LOOK.PLAIN} onSelect={open}>
        <StartSections managers={managers} asking={asking} goTo={goTo} />
      </RowList>
    </Screen>
  );
}

function SearchOpening() {
  return (
    <Screen>
      <EmptyState title={READING_RECENT} symbol={GLYPH.SEARCH} loading />
    </Screen>
  );
}

function SearchRecentList({ leave }: { readonly leave: (() => void) | undefined }) {
  const { results, status, deletion, later } = useRecentScreen({ leave });

  return (
    <>
      <Screen>{results}</Screen>
      <StatusQuestionAsk question={status} />
      <StatusQuestionAsk question={deletion} />
      {later.sheet}
    </>
  );
}

function useSearchTabBegun(pushed: boolean): boolean {
  const segments = useSegments();
  const shown = pushed || iosTabOfGroup(tabGroupOf(segments)) === IOS_TAB.SEARCH;
  const settled = useLaunchSettled();
  const [begun, begin] = useState(pushed || settled);

  useEffect(() => {
    if (shown || settled) startTransition(() => begin(true));
  }, [shown, settled]);

  return begun;
}

function scopeTotal(found: FoundHere, scope: SearchScope): number {
  return Object.values(SEARCH_SECTION)
    .filter((kind) => scope === SEARCH_SCOPE.ALL || sectionScope(kind) === scope)
    .reduce((sum, kind) => sum + (found[kind] ?? []).length, 0);
}

function useSearchScreen(words: SearchWords, opens: SearchOpens) {
  const { query, stage, show, sort, setSort, retype } = words;
  const typing = stage === SEARCH_STAGE.TYPING;
  const scope = typing ? SEARCH_SCOPE.ALL : words.scope;
  const searched = !typing && MESSAGES_SEARCHED.has(scope);
  const found = useFoundHere(useSearchFound(query, sort, searched), scope);
  const inboxShown = useInboxShown();
  const doors = useTaskRowDoors();
  const { listing, status, deletion } = useListingAsks(found.listing, doors);
  const later = useLater();
  const asking = useAgentRowAsk();
  const shown = scopedFound(found, scope);
  const open = useOpenPicked(foundRoutes(shown), opens);
  const goTo = useGoTo(opens.leave);
  const places = scope === SEARCH_SCOPE.ALL ? goToShown(goTo.reached, found.answered) : [];
  const reading = scopeReading(found, scope);
  const none = places.length === 0 && Object.values(shown).every((rows) => rows.length === 0);
  const unread = scopeUnread(found, scope);

  const type: ListFilter = {
    label: SEARCH_SCOPE_TITLE[scope],
    set: scope !== SEARCH_SCOPE.ALL,
    menu: {
      label: SEARCH_TYPE_WORDS.TYPE,
      choices: (inboxShown ? SCOPES : SCOPES_WITHOUT_INBOX).map((each) => ({
        label: SEARCH_SCOPE_TITLE[each],
        on: each === scope,
        onPress: () => show(each),
      })),
    },
  };

  const filters = useSearchFilters({
    query,
    setQuery: retype,
    sort,
    setSort,
    workspaceId: found.listing.workspace?.id,
    type,
    tally: reading === undefined ? searchTallyWords(scopeTotal(found, scope)) : undefined,
    messages: scope === SEARCH_SCOPE.MESSAGES,
  });

  const empty = !typing && none;

  const searchRow = !typing ? undefined : (
    <ListSection>
      <LinkRow
        symbol={GLYPH.SEARCH}
        label={searchMessagesForWords(query)}
        onPress={() => show(SEARCH_SCOPE.MESSAGES)}
      />
    </ListSection>
  );

  const results = (
    <FoundList
      found={found}
      query={query}
      scope={scope}
      show={show}
      listing={listing}
      onOpen={open}
      laterMenu={later.threadMenu}
      asking={asking}
      picked={opens.beside}
      filters={typing ? undefined : filters}
      searchRow={searchRow}
      after={<GoToSection places={places} look={GO_TO_LOOK.COMMANDS} onGo={goTo.go} />}
      empty={
        !empty ? undefined : reading !== undefined ? (
          <EmptyState title={reading} symbol={GLYPH.SEARCH} loading />
        ) : unread !== undefined ? (
          <EmptyState title={unread.title} symbol={GLYPH.FAILED} readFailed retry={unread.retry} />
        ) : (
          <EmptyState
            title={noResultsForWords(found.answered)}
            symbol={GLYPH.SEARCH}
            description={NO_RESULTS_HINT}
          />
        )
      }
    />
  );

  return { listing, results, status, deletion, later };
}

function SearchStackFound({
  leave,
  ...words
}: SearchWords & { readonly leave: (() => void) | undefined }) {
  const { results, status, deletion, later } = useSearchScreen(words, { leave });

  return (
    <>
      <Screen>{results}</Screen>
      <StatusQuestionAsk question={status} />
      <StatusQuestionAsk question={deletion} />
      {later.sheet}
    </>
  );
}

function SearchStackScreen(words: SearchWords) {
  const { query, setQuery, scope } = words;
  const placeholder = searchPlaceholder(scope);
  const field = useRefilledSearchField(query);
  const switcher = useWorkspaceSwitcher();
  const railSwitcher = useRailSwitcher(switcher);
  const regular = useWindowSizeClass() !== WINDOW_SIZE_CLASS.COMPACT;
  const rail = useSideRail();
  const router = useRouter();
  const pushed = useOwnTab() !== IOS_TAB.SEARCH;
  const focused = useIsFocused();
  const ready = useAfterPushTransition();
  const stood = usePushStood();
  const begun = useSearchTabBegun(pushed);
  const drawn = useDeferredValue(true, false);
  const leave = regular ? () => field.current?.cancelSearch() : undefined;

  useEffect(() => {
    if (APP_SIDEBAR || !focused || !(ready || stood)) return undefined;

    return field.focusOnArrival(focusRetryTimer);
  }, [field, focused, ready, stood]);

  const { [SEARCH_FOCUS_PARAM]: focusAsked } = useLocalSearchParams<{
    [SEARCH_FOCUS_PARAM]?: string;
  }>();

  useEffect(() => {
    if (focusAsked === undefined) return;

    field.focusOnce();
    router.setParams({ [SEARCH_FOCUS_PARAM]: undefined });
  }, [focusAsked, field, router]);

  return (
    <>
      <Stack.Screen options={{ title: SEARCH_TITLE }}>
        <Stack.SearchBar
          ref={field}
          {...(regular
            ? { placement: "stacked" }
            : { hideNavigationBar: false, ...(rail && { placement: "stacked" }) })}
          placeholder={placeholder}
          onFocus={field.focusLanded}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onSearchButtonPress={() => {
            field.current?.blur();

            if (query.trim() !== "") words.show(SEARCH_SCOPE.MESSAGES);
          }}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      {pushed ? null : <SettingsBarButton switcher={switcher} />}
      <Stack.Toolbar placement="right">{railSwitcher}</Stack.Toolbar>
      {query.trim() !== "" ? (
        <SearchStackFound
          {...words}
          retype={(typed) => {
            field.current?.setText(typed);
            words.retype(typed);
          }}
          leave={leave}
        />
      ) : !drawn ? (
        <SearchOpening />
      ) : begun ? (
        <SearchRecentList leave={leave} />
      ) : (
        <SearchStartList leave={leave} />
      )}
    </>
  );
}

export function SearchListColumn() {
  const held = useContext(SearchWordsContext);

  if (held === undefined) throw new Error("An iPad's Search stands under SearchWordsProvider.");

  return <SearchColumnRows {...held} />;
}

function SearchColumnRows({ picked, pick, ...words }: SearchHeld) {
  const { query, setQuery, scope } = words;
  const opens = { beside: { picked, pick } };
  const found = useSearchScreen(words, opens);
  const recent = useRecentScreen(opens);
  const shown = query.trim() !== "" ? found : recent;

  return (
    <>
      <ListColumn
        view={<OwnTabContext value={IOS_TAB.SEARCH}>{shown.results}</OwnTabContext>}
        bar={{
          title: SEARCH_TITLE,
          search: {
            placeholder: searchPlaceholder(scope),
            text: query,
            onChange: setQuery,
            refilled: words.refilled,
          },
        }}
      />
      <StatusQuestionAsk question={shown.status} />
      <StatusQuestionAsk question={shown.deletion} />
      {found.later.sheet}
      {recent.later.sheet}
    </>
  );
}

function SearchPageScreen({ query, pick }: SearchHeld) {
  const detailBar = useDetailColumnBar(undefined);
  const build = useSplitBuild();
  const navigation = useNavigation<SearchRootNavigation>();
  const words = query.trim() === "" ? DETAIL_BEFORE_TYPED : DETAIL_NONE_PICKED;

  useFocusEffect(useCallback(() => pick(undefined), [pick]));

  useEffect(() => {
    dropStalePick(navigation);
    searchRoot = navigation;
  }, [navigation]);

  useListOverEmptyPage(true);

  return (
    <TabColumns
      build={build}
      sidebar={null}
      detail={
        <EmptyState title={words.TITLE} symbol={GLYPH.SEARCH} description={words.DESCRIPTION} />
      }
      detailBar={detailBar}
    />
  );
}

type SearchHeld = SearchWords & SearchPicked;

const SearchWordsContext = createContext<SearchHeld | undefined>(undefined);

function useSearchWords(): SearchWords {
  const [query, setTyped] = useState("");
  const [chosen, setScope] = useState<SearchScope>(SEARCH_SCOPE.ALL);
  const [stage, setStage] = useState<SearchStage>(SEARCH_STAGE.TYPING);
  const [sort, setSort] = useState<MessageSearchSort>(MESSAGE_SEARCH_SORT.BEST);
  const [refilled, refill] = useState(0);
  const retyped = useRef<string | undefined>(undefined);
  const inboxShown = useInboxShown();
  const scope = inboxShown || chosen !== SEARCH_SCOPE.INBOX ? chosen : SEARCH_SCOPE.ALL;

  const setQuery = (typed: string) => {
    setTyped(typed);

    if (typed === retyped.current) return;
    retyped.current = undefined;
    setStage(SEARCH_STAGE.TYPING);

    if (typed.trim() === "") setScope(SEARCH_SCOPE.ALL);
  };

  const retype = (typed: string) => {
    retyped.current = typed;
    setTyped(typed);
    refill((was) => was + 1);
  };

  const show = (each: SearchScope) => {
    lowerKeyboard();
    setScope(each);
    setStage(SEARCH_STAGE.RESULTS);
  };

  return { query, setQuery, scope, stage, show, sort, setSort, retype, refilled };
}

export function SearchWordsProvider({ children }: { readonly children: ReactNode }) {
  const [picked, pick] = useState<string | undefined>(undefined);

  return (
    <SearchWordsContext value={{ ...useSearchWords(), picked, pick }}>
      {children}
    </SearchWordsContext>
  );
}

export function SearchScreen() {
  const shared = useContext(SearchWordsContext);
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;

  return (
    <FaceAsking>
      {shared === undefined ? (
        <SearchOwnRoot />
      ) : regular ? (
        <SearchPageScreen {...shared} />
      ) : (
        <SearchStackScreen {...shared} />
      )}
    </FaceAsking>
  );
}

function SearchOwnRoot() {
  return <SearchStackScreen {...useSearchWords()} />;
}
