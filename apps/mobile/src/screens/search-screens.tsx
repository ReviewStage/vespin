// search-screens.tsx -- the Search tab: the system's search field in its bar over the tasks, Inbox items, agents, people, and automations it finds, scoped as ⌘K's filters scope them (All, Tasks, Inbox, People, Automations; agents under All alone, as ⌘K has no Agents filter), then the places it goes to under Commands as "Go to …", as ⌘K finds them, and the row that starts a task on what was typed; or, before anything is typed, those last opened, the workspace's Managers, and those places, each row drawn by its own list's row.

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
import type { InboxItem } from "@repo/features/inbox-wire";
import {
  IOS_TAB,
  iosAgentRoute,
  iosAppRouteOf,
  iosRouteOnTab,
  iosTabOfGroup,
} from "@repo/features/ios-app-links";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import {
  SEARCH_FOUND_KIND,
  SEARCH_FOUND_TITLE,
  SEARCH_SCOPE,
  SEARCH_SCOPE_TITLE,
  SEARCH_SECTION,
  type SearchScope,
  type SearchSection,
  SHOW_ALL,
  scopedFound,
  searchPlaceholder,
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
  startTaskLabel,
} from "@repo/features/search-go-to-model";
import { RECENT_WORDS } from "@repo/features/search-recent-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { NO_RESULTS_HINT, noResultsForWords, readingWords } from "@repo/features/words";
import { MEMBER_WORDS, WORKSPACE_READ_FAILED } from "@repo/features/workspace-settings-words";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import {
  AUTOMATION_ROW_LOOK,
  AutomationRow,
  EmptyState,
  firingLook,
  GLYPH,
  type Glyph,
  glyphSymbol,
  LIST_LOOK,
  LinkRow,
  ListColumn,
  type ListScopes,
  ListSection,
  MEMBER_ROW_LOOK,
  MemberRow,
  type MemberRowLook,
  RowForEach,
  RowList,
  type RowSubmenu,
  SCOPE_LOOK,
  Screen,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import {
  type NativeStackNavigationProp,
  Stack,
  useFocusEffect,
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
  useEffect,
  useState,
} from "react";
import { FaceAsking } from "../agents/face-ask.js";
import { useWorkspaceManagers } from "../agents/use-managers.js";
import { AUTOMATIONS_ROUTE, automationRoute } from "../automations/automation-routes.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { useInboxActs } from "../inbox/use-inbox.js";
import { useMemberPictures } from "../member-pictures.js";
import { lowerKeyboard } from "../native-interactions-module.js";
import { forgetRecentOpened } from "../search/recent-opened.js";
import {
  type SearchFound,
  type SearchRecentRow,
  useSearchFound,
  useSearchRecent,
} from "../search/use-search.js";
import { SEARCH_FOCUS_PARAM, useRefilledSearchField } from "../search-field.js";
import { SettingsBarButton, useOpenSettings } from "../settings-button.js";
import { APP_SIDEBAR } from "../sidebar-shown.js";
import { showPickedPage, TabColumns } from "../split-columns.js";
import { OwnTabContext, tabGroupOf, useOnTab } from "../tab-route.js";
import { type TasksListing, useListingAsks, useTasksWorkspace } from "../tasks/use-tasks.js";
import { useWorkspaceSwitcher } from "../workspace-switcher.js";
import { useComposeAction, useDetailColumnBar, useSplitBuild } from "./app-sidebar.js";
import { useRemind } from "./inbox-remind.js";
import { InboxItemRow, InboxItemRows } from "./inbox-screens.js";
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

/** The Search tab's name, at its head. */
const SEARCH_TITLE = "Search";

/** What a search under Tasks says while the task list is still being read. */
const READING_TASKS = `${readingWords("your tasks")}…`;

/** What a search under People says while the workspace's members are still being read. */
const READING_PEOPLE = `${readingWords("the members")}…`;

/** What a search under Automations says while the workspace's automations are still being read. */
const READING_AUTOMATIONS = `${readingWords("the automations")}…`;

/** What an iPad's Search detail says before anything is typed, in the system's empty state, as Notes' and Mail's empty detail stands. */
const DETAIL_BEFORE_TYPED = {
  TITLE: "Search",
  DESCRIPTION: "Tasks, threads, agents, people, and automations you find open here.",
} as const;

/** What an iPad's Search detail says once something is typed, while no result is open in it. */
const DETAIL_NONE_PICKED = {
  TITLE: "No result selected",
  DESCRIPTION: "Pick a result to open it here, beside the results.",
} as const;

/** Search's root route on its own stack, which an iPad's detail goes back to before it opens another result. */
const SEARCH_ROOT_ROUTE = iosRouteOnTab("/search", IOS_TAB.SEARCH);

/** What the scopes choose, heard by VoiceOver before the scope chosen. */
const SCOPE_LABEL = "Show";

/** The scopes, in the order they stand: All, then each kind. */
const SCOPES: readonly SearchScope[] = Object.values(SEARCH_SCOPE);

/** The scopes while the member turned the Inbox off, which leave its own out. */
const SCOPES_WITHOUT_INBOX = SCOPES.filter((each) => each !== SEARCH_SCOPE.INBOX);

/** Every place Go to lists, in the order it lists them. */
const GO_TO_PLACES: readonly GoTo[] = Object.values(GO_TO);

/** The glyph each place Go to lists leads with, the one its own button or row leads with elsewhere. */
const GO_TO_GLYPH = {
  [GO_TO.AUTOMATIONS]: GLYPH.AUTOMATION,
  [GO_TO.SETTINGS]: GLYPH.SETTINGS,
} as const satisfies Record<GoTo, Glyph>;

/** New task's sheet, which a typed query opens with its words as the prompt. */
const NEW_TASK_ROUTE = "/start-task";

/** The screen a task's row opens: its Overview, on its own tab. */
function taskRoute(task: TaskSummary): string | undefined {
  return iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId: task.id });
}

/** The screen a thread's row opens: the thread, under its task, or by its id alone where it stands on no task, a Manager's. */
function threadRoute({ holder, item }: InboxListed<InboxAnyHolder>): string | undefined {
  return iosAppRouteOf({
    kind: LINK_DESTINATION.INBOX_ITEM,
    taskId: holderTask(holder)?.id,
    itemId: item.id,
  });
}

/** The screen each row found opens, by the row's id: a task's Overview, an item's thread, an agent's page, a person's page, an automation's page, each in its own tab. */
function foundRoutes(found: SearchFound): ReadonlyMap<string, string | undefined> {
  return new Map([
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

/** The screen a recent row opens, as the same row found opens. */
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

/** The result an iPad's Search stands open in its own detail column, by its row's id, and how to change it; none while its detail stands empty. */
type SearchPicked = {
  readonly picked: string | undefined;
  readonly pick: (id: string | undefined) => void;
};

/** Search's root's own navigation on an iPad, whose stack says how many pages stand over it and tells when its transition back in ends. */
type SearchRootNavigation = NativeStackNavigationProp<Record<string, undefined>>;

/** Search's root's navigation on an iPad, kept by its page (`SearchPageScreen`), for a pick from the list column, which stands outside every route, to read its stack. */
let searchRoot: SearchRootNavigation | null = null;

/** A result picked while Search's detail goes back to its root, waiting for the pop to end: the root it waits on, how to stop waiting, and the latest pick's route and how to keep it picked. */
type PendingPick = {
  readonly root: SearchRootNavigation;
  readonly stop: () => void;
  readonly route: string;
  readonly kept: () => void;
};

/** The pick waiting on a pop, while one runs (`openBeside`). */
let pendingPick: PendingPick | null = null;

/**
 * Lets go of a pick waiting on a root other than `root`, as when Search's
 * stack was left mid-pop and stands anew, since the root it waited on, and
 * its listener, went with the old stack and would never open it.
 */
function dropStalePick(root: SearchRootNavigation | null): void {
  if (pendingPick === null || pendingPick.root === root) return;

  pendingPick.stop();
  pendingPick = null;
}

/**
 * Opens a result in Search's detail, replacing what stands there, as a pick
 * in Mail's list replaces the message: pushed where nothing stands over the
 * root; put in the place of the one result standing, so no pop and push
 * cross; or, where pages stand over that result, pushed only once the root's
 * transition back in has ended, as `useSplitSelection` picks under a page,
 * since a push dispatched while the pop still drew raced it. Note that a
 * pick made while that pop runs takes the waiting one's place rather than
 * pushing at once, so the last result picked is the one that opens.
 */
function openBeside(router: ReturnType<typeof useRouter>, route: string, kept: () => void): void {
  const root = searchRoot;
  const pages = (root?.getState().routes.length ?? 1) - 1;

  dropStalePick(root);
  kept();

  if (pendingPick !== null) {
    pendingPick = { ...pendingPick, route, kept };
  } else if (root === null || pages === 0) {
    router.push(route);
  } else if (pages === 1) {
    router.replace(route);
  } else {
    const stop = root.addListener("transitionEnd", (event) => {
      if (event.data.closing) return;
      stop();
      const latest = pendingPick;
      pendingPick = null;

      if (latest === null) return;
      router.push(latest.route);
      // Note that the pick is kept again, since the root coming back in front let it go (`SearchPageScreen`).
      latest.kept();
    });

    pendingPick = { root, stop, route, kept };
    router.dismissTo(SEARCH_ROOT_ROUTE);
  }
}

/**
 * Where a pick from the results or from Recent opens: on its own tab, the
 * search ended first where `leave` is given (the Stack's Search), or, where
 * `beside` is given, in Search's own detail column beside the results, as
 * Mail and Notes open a search's result (an iPad's, Dean's P2, Dec 1, 2026).
 */
type SearchOpens = {
  readonly leave?: (() => void) | undefined;
  readonly beside?: SearchPicked | undefined;
};

/**
 * Opens a row's route, as a pick from the results or from Recent does: the
 * keyboard the field raised lowered first, as Mail and Notes lower it; then
 * beside the results on Search's own stack (`beside`), the page standing
 * there replaced, as Mail's message list replaces the message (`openBeside`), or else
 * on the tab it belongs on, the search ended before the route opens where
 * `leave` is given.
 */
function useOpenPicked(
  routes: ReadonlyMap<string, string | undefined>,
  { leave, beside }: SearchOpens,
): (id: string) => void {
  const router = useRouter();
  const onTab = useOnTab();

  return (id) => {
    lowerKeyboard();
    const route = routes.get(id);

    if (route === undefined) return;

    if (beside !== undefined) {
      openBeside(router, iosRouteOnTab(route, IOS_TAB.SEARCH), () => beside.pick(id));
      showPickedPage();

      return;
    }

    // Note that the search is ended before the route opens, because a regular window opens it on its own tab, and the iPad's top tab bar, folded into the field while it is searched, stood folded over the tab it switched to, with no way back to Search; blurring the field alone left it folded.
    leave?.();
    router.push(onTab(route));
  };
}

/**
 * The places Go to lists, those the account reaches, and what opens each:
 * Automations, and Settings as Settings opens, a sheet over the tabs. The keyboard is lowered first, as a pick lowers it.
 */
function useGoTo(leave: (() => void) | undefined) {
  const router = useRouter();
  const onTab = useOnTab();
  const openSettings = useOpenSettings();

  const go = (place: GoTo) => {
    lowerKeyboard();

    switch (place) {
      case GO_TO.AUTOMATIONS:
        leave?.();
        // Note that an iPhone pushes Automations on the tab standing, as it has no tab of its own, and an iPad goes to its place, named on its own stack, as the sidebar's row goes, whatever the window's width or the Inbox's setting.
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

/** How the places stand: under Go to by their names before anything is typed, or once something is, under Commands as "Go to …", as ⌘K lists the places it goes to among its commands. */
const GO_TO_LOOK = {
  PLACES: "places",
  COMMANDS: "commands",
} as const;

type GoToLook = (typeof GO_TO_LOOK)[keyof typeof GO_TO_LOOK];

/** Each look's heading and what each place's row says under it. */
const GO_TO_LOOK_WORDS = {
  [GO_TO_LOOK.PLACES]: { title: GO_TO_WORDS.TITLE, label: (place: GoTo) => GO_TO_TITLE[place] },
  [GO_TO_LOOK.COMMANDS]: { title: GO_TO_WORDS.COMMANDS, label: goToCommandLabel },
} as const satisfies Record<
  GoToLook,
  { readonly title: string; readonly label: (place: GoTo) => string }
>;

/** The places `places` names in `look`, each its glyph and words; nothing where none is named. */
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
    <ListSection title={words.title}>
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

/** The row that starts a task on what was typed, New task opening with it as the prompt, as ⌘K's last row does; nothing while nothing is typed. */
function StartTaskSection({ query }: { readonly query: string }) {
  const router = useRouter();
  const label = startTaskLabel(query);

  if (label === undefined) return null;

  return (
    <ListSection>
      <LinkRow
        symbol={GLYPH.ADD}
        label={label}
        onPress={() => {
          lowerKeyboard();
          router.push({ pathname: NEW_TASK_ROUTE, params: { prompt: query.trim() } });
        }}
      />
    </ListSection>
  );
}

/**
 * What a scope's rows are still being read from, as the words its wait
 * says, so it never says it found nothing before the lists it searches have
 * answered: Inbox waits on the Inbox's first read and on the service's
 * search of older items, Tasks on the task list, which holds the agents
 * too, People on the members, Automations on the automations, and All on
 * the Inbox or the task list; none once they answered.
 */
function scopeReading(found: SearchFound, scope: SearchScope): string | undefined {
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
    case SEARCH_SCOPE.ALL:
      return found.inboxReading
        ? READING_INBOX
        : found.tasksReading
          ? READING_TASKS
          : found.inboxSearching
            ? SEARCHING_OLDER_INBOX
            : undefined;
  }
}

/** What a scope says where a read it searches failed, and its Try again: the members' under People, the automations' under Automations, and either under All; none where none failed. */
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

  switch (scope) {
    case SEARCH_SCOPE.PEOPLE:
      return people;
    case SEARCH_SCOPE.AUTOMATIONS:
      return automations;
    case SEARCH_SCOPE.ALL:
      return people ?? automations;
    default:
      return undefined;
  }
}

/**
 * An automation found, as the Automations tab lists it: what fires it and
 * how its newest run went, faded while it is off, a press opening its page.
 * Its acts stay on the Automations tab, as ⌘K's row only opens it.
 */
function FoundAutomationRow({
  automation,
  beside,
  onOpen,
}: {
  readonly automation: AutomationSummary;
  /** Whether its page opens beside the list, where it stands selected while open. */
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

/** A person found, as ⌘K's People lists them: their face, their name, and You or their address, a press opening their page. */
function FoundPersonRow({
  member,
  readerId,
  look,
  onOpen,
}: {
  readonly member: WorkspaceMember;
  readonly readerId: string | undefined;
  /** Whether the person's page is pushed over the list, under the chevron, or opens beside it, under none. */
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

/** The query and the scope, and how to change them, held by the tab's root screen above its two layouts. */
type SearchWords = {
  readonly query: string;
  readonly setQuery: (query: string) => void;
  readonly scope: SearchScope;
  readonly setScope: (scope: SearchScope) => void;
};

/**
 * What the query found, as its scope lists it: under All a section per kind
 * that found any, Tasks, Inbox, Agents, People, then Automations, each its
 * best few under a heading counting all it found; under a kind's scope that
 * kind alone, with no heading. Each row is drawn as its own list draws it, and a pull reads
 * the Inbox and the task list again.
 */
function FoundList({
  found,
  query,
  scope,
  setScope,
  listing,
  onOpen,
  remindMenu,
  asking,
  scopes,
  picked,
  empty,
  after,
}: {
  readonly found: SearchFound;
  /** What was typed, whose words each row's title sets in bold. */
  readonly query: string;
  readonly scope: SearchScope;
  /** Narrows the search to one kind, as a section's Show all does. */
  readonly setScope: (scope: SearchScope) => void;
  /** The Tasks listing a task's row acts through, its status asking first where it stops agents. */
  readonly listing: TasksListing;
  readonly onOpen: (id: string) => void;
  /** Remind me's times on a thread found, as the Inbox's row offers them. */
  readonly remindMenu: (item: InboxItem) => RowSubmenu;
  /** Archive and Permanently delete on an agent found, each asked first by its row, as a task's Agents ask. */
  readonly asking: AgentAsking;
  /** The scopes the results list under, standing as the list's first row. */
  readonly scopes: ListScopes;
  /** The result open beside the list, which stands selected, as Mail's open message does; none where a pick is pushed over the list. */
  readonly picked?: SearchPicked | undefined;
  /** What stands over the list while the scope found nothing. */
  readonly empty?: ReactNode | undefined;
  /** What stands under the rows found: the places Go to names and the row that starts a task. */
  readonly after?: ReactNode | undefined;
}) {
  const { mark, resolve, refresh, refreshTasks } = useInboxActs();
  const pictureOf = useMemberPictures();
  const shown = scopedFound(found, scope);
  // Note that a heading names a kind only among the others, so a kind's own scope lists its rows under none.
  const titled = scope === SEARCH_SCOPE.ALL;

  // Note that a kind cut short under All ends its header in Show all, which narrows to the kind, and one cut short under its own scope, or under All where no scope narrows to it, as the agents, says so under its rows, so no cut is silent.
  const cut = (kind: SearchSection) => {
    const total = found[kind].length;
    const listed = shown[kind].length;
    const own = sectionScope(kind);

    if (listed >= total) return {};

    if (titled && own !== undefined) {
      return {
        more: { label: SHOW_ALL, heard: showAllHeard(kind, total), onPress: () => setScope(own) },
      };
    }

    return { footer: shownOfWords(listed, total) };
  };

  return (
    <RowList
      look={LIST_LOOK.PLAIN}
      searched={query}
      scopes={scopes}
      selected={picked?.picked}
      onSelect={onOpen}
      onRefresh={async () => {
        // Note that a pull reads again whatever the search found nothing in because its read failed, as its Try again does.
        found.peopleUnread?.();
        found.automationsUnread?.();
        await Promise.all([refresh(), refreshTasks()]);
      }}
      empty={empty}
    >
      {shown.tasks.length === 0 ? null : (
        <ListSection
          title={titled ? SEARCH_FOUND_TITLE[SEARCH_FOUND_KIND.TASKS] : undefined}
          count={found.tasks.length}
          {...cut(SEARCH_SECTION.TASKS)}
        >
          <TaskRows tasks={shown.tasks} listing={listing} />
        </ListSection>
      )}
      {shown.inbox.length === 0 ? null : (
        <ListSection
          title={titled ? SEARCH_FOUND_TITLE[SEARCH_FOUND_KIND.INBOX] : undefined}
          count={found.inbox.length}
          {...cut(SEARCH_SECTION.INBOX)}
        >
          <InboxItemRows
            listed={shown.inbox}
            readerId={found.readerId}
            pictureOf={pictureOf}
            onMark={mark}
            remindMenu={remindMenu}
            onResolve={resolve}
          />
        </ListSection>
      )}
      {shown.agents.length === 0 ? null : (
        <ListSection
          title={titled ? SEARCH_FOUND_TITLE[SEARCH_FOUND_KIND.AGENTS] : undefined}
          count={found.agents.length}
          {...cut(SEARCH_SECTION.AGENTS)}
        >
          {shown.agents.map((line) => (
            <TaskAgentRow
              key={line.agent.id}
              line={line}
              task={line.agent.taskId === null ? undefined : found.tasksById.get(line.agent.taskId)}
              named
              asking={asking}
            />
          ))}
        </ListSection>
      )}
      {shown.people.length === 0 ? null : (
        <ListSection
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
      {shown.automations.length === 0 ? null : (
        <ListSection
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
      {after}
    </RowList>
  );
}

/**
 * What Search draws before anything is typed, in either window, as Apple's
 * own search tabs list their recents under the field: the tasks, threads,
 * and agents last opened on this phone, newest first, each drawn as its own
 * list draws it, under Recent with Clear at its end; then the workspace's
 * Managers, as the panel's sidebar lists them; then the places Go to names,
 * as ⌘K goes somewhere by name. A pick opens as a result's does, and the
 * questions and sheets a row's acts raise stand beside it.
 */
function useRecentScreen(opens: SearchOpens) {
  const recent = useSearchRecent();
  const { mark, resolve, refresh, refreshTasks } = useInboxActs();
  const pictureOf = useMemberPictures();
  const doors = useTaskRowDoors();
  const { listing, status, deletion } = useListingAsks(recent.listing, doors);
  const remind = useRemind();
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
      {recent.rows.length === 0 ? null : (
        <ListSection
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
                      remindMenu={remind.itemMenu}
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
      )}
      <StartSections managers={managers} asking={asking} goTo={goTo} />
    </RowList>
  );

  return { results, status, deletion, remind };
}

/** Search's Managers and Go to, as they stand under Recent, or alone before Recent is first read. */
function StartSections({
  managers,
  asking,
  goTo,
}: {
  readonly managers: readonly ListedAgent[];
  readonly asking: AgentAsking;
  readonly goTo: ReturnType<typeof useGoTo>;
}) {
  return (
    <>
      {managers.length === 0 ? null : (
        <ListSection title={GO_TO_WORDS.MANAGERS}>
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
    </>
  );
}

/**
 * What Search draws with nothing typed before Recent is first read: its
 * Managers and Go to, which read no whole list, so the tab's first frame
 * stands drawn rather than bare while Recent's reads begin behind it.
 */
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

/** What Search draws before anything is typed under the Stack's bar, with the questions and sheets its rows' acts raise beside it. */
function SearchRecentList({ leave }: { readonly leave: (() => void) | undefined }) {
  const { results, status, deletion, remind } = useRecentScreen({ leave });

  return (
    <>
      <Screen>{results}</Screen>
      <StatusQuestionAsk question={status} />
      <StatusQuestionAsk question={deletion} />
      {remind.sheet}
    </>
  );
}

/**
 * Whether the Search tab has been shown since launch, by the route's
 * segments (`(tabs)`, `(search)`, ...): its root or a page pushed on its own
 * stack. Note that Recent stands from then on, as a tab's whole-list read
 * stays once begun (`useWholeListRead`), so a return finds its rows and its
 * scroll where they were rather than read and drawn again; before Search is
 * first shown it reads nothing. Note that the first showing begins Recent in
 * a transition, because its first render reads the task list and the Inbox
 * whole, and inside the tab's own switch it held a bare page about 0.9 s on
 * a busy account; Managers and Go to stand drawn meanwhile.
 */
function useSearchTabBegun(): boolean {
  const shown = iosTabOfGroup(tabGroupOf(useSegments())) === IOS_TAB.SEARCH;
  const [begun, begin] = useState(false);

  useEffect(() => {
    if (shown) startTransition(() => begin(true));
  }, [shown]);

  return begun;
}

/**
 * What the Search tab reads and draws once something is typed, in either
 * window: what the query finds of the workspace's tasks, the reader's Inbox,
 * and the agents on its tasks, each kind best first, under the scopes, and
 * what opens a row found, each in its own tab; the questions and sheets a
 * found row's acts raise stand beside it. Note that only a typed query
 * mounts it, because the tab stays mounted behind the others, and building
 * every listing on each delivery with nothing typed cost every tap in the
 * app.
 */
function useSearchScreen({ query, scope, setScope }: SearchWords, opens: SearchOpens) {
  const found = useSearchFound(query);
  const inboxShown = useInboxShown();
  // Note that a task found acts as on the Tasks tab: Done or Canceled asks first where it stops agents, and a delete always asks.
  const doors = useTaskRowDoors();
  const { listing, status, deletion } = useListingAsks(found.listing, doors);
  const remind = useRemind();
  const asking = useAgentRowAsk();
  const open = useOpenPicked(foundRoutes(found), opens);
  const goTo = useGoTo(opens.leave);
  // Note that the places found stand under All alone, as Commands, since a kind's own scope lists that kind.
  // Note that the places are matched to the words the rows were found for, so the empty state and Commands never disagree while the finding catches up with a key typed.
  const places = scope === SEARCH_SCOPE.ALL ? goToShown(goTo.reached, found.answered) : [];

  const shown = scopedFound(found, scope);
  const reading = scopeReading(found, scope);
  // Note that a place found is a result too, as a command found is in ⌘K, so a query that finds only Settings never says it found nothing.
  const none = places.length === 0 && Object.values(shown).every((rows) => rows.length === 0);

  const scopes = (inboxShown ? SCOPES : SCOPES_WITHOUT_INBOX).map((each) => ({
    label: SEARCH_SCOPE_TITLE[each],
    selected: each === scope,
    onPress: () => setScope(each),
  }));

  // Note that a scope that found nothing says so only once the lists it searches have answered, and until the finding catches up with a key typed it keeps what the last words found, their rows or their empty state alike, as the panel's ⌘K does, so a key typed never blanks the page.
  const unread = scopeUnread(found, scope);
  const empty = none;

  // Note that the scopes stand as the results' first row, so they scroll away with them, and over a scope that found nothing, so another is one tap away, a miss saying it in Apple's own words under the query. The list stands even where the scope found nothing, its words its one row, so a pull still reads the workspace again.
  const results = (
    <FoundList
      // Note that the scopes stand as a row of chips in either window, right under an iPad's field and over the results an iPhone's field stands under, since five segments across an iPhone cut "Automations" short (seen on the iPhone 18 Pro) and a menu picker hid the scopes in the screen's corner, away from the field (STAG-5203, the developer's pick, Nov 30, 2026). Note that they stand over the results rather than over an iPhone's field at the foot, since iOS offers no supported way to stand a view on its search tab's field.
      scopes={{ label: SCOPE_LABEL, scopes, look: SCOPE_LOOK.CHIPS }}
      found={found}
      query={query}
      scope={scope}
      setScope={setScope}
      listing={listing}
      onOpen={open}
      remindMenu={remind.itemMenu}
      asking={asking}
      picked={opens.beside}
      after={
        <>
          <GoToSection places={places} look={GO_TO_LOOK.COMMANDS} onGo={goTo.go} />
          <StartTaskSection query={query} />
        </>
      }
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

  return { listing, results, status, deletion, remind };
}

/** What a typed query finds under the Stack's bar, with the questions and sheets its rows' acts raise beside it. */
function SearchStackFound({
  leave,
  ...words
}: SearchWords & { readonly leave: (() => void) | undefined }) {
  const { results, status, deletion, remind } = useSearchScreen(words, { leave });

  return (
    <>
      <Screen>{results}</Screen>
      <StatusQuestionAsk question={status} />
      <StatusQuestionAsk question={deletion} />
      {remind.sheet}
    </>
  );
}

/**
 * Search under the Stack's bar, as ⌘K finds things for a phone: the system's
 * field in the Stack's bar over what it finds, or what it finds before
 * anything is typed, and that nothing matches where nothing does. A tap on
 * the tab leaves the field as it was, as the system's search tabs do, so a
 * query is typed once the field is pressed; where code opens Search to type,
 * such as ⌘F, it asks for the focus by a param, taken once.
 * The keyboard's Search key lowers the keyboard, as Mail's does, so the
 * results stand whole under the field.
 */
function SearchStackScreen(words: SearchWords) {
  const { query, setQuery, scope } = words;
  const placeholder = searchPlaceholder(scope);
  const field = useRefilledSearchField(query);
  const switcher = useWorkspaceSwitcher();
  const compose = useComposeAction();
  const regular = useWindowSizeClass() !== WINDOW_SIZE_CLASS.COMPACT;
  const router = useRouter();
  const begun = useSearchTabBegun();
  // Note that only a regular window ends the search, since it opens the pick on another tab, while a compact one pushes it on Search's own stack, whose results Back returns to.
  const leave = regular ? () => field.current?.cancelSearch() : undefined;

  // Note that the field is focused here only where code opened Search, since the system focuses it as the tab is tapped.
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
        {/* Note that a regular window stands the field on its own row under the bar, because iPadOS folds a field placed at the bar's trailing edge into a button wherever the floating tab bar takes the bar's middle (portrait, or landscape with the sidebar hidden), and Search then drew nothing at all. A compact window keeps the system's own place, the search tab's field. */}
        <Stack.SearchBar
          ref={field}
          {...(regular && { placement: "stacked" })}
          placeholder={placeholder}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onSearchButtonPress={() => field.current?.blur()}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      <SettingsBarButton switcher={switcher} />
      {/* Note that New task's compose ends the bar, as every tab root's does. */}
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon={compose.symbol === undefined ? undefined : glyphSymbol(compose.symbol)}
          accessibilityLabel={compose.label}
          onPress={compose.onPress}
        >
          {compose.label}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      {query.trim() !== "" ? (
        <SearchStackFound {...words} leave={leave} />
      ) : begun ? (
        <SearchRecentList leave={leave} />
      ) : (
        <SearchStartList leave={leave} />
      )}
    </>
  );
}

/**
 * Search's list on an iPad, in the middle column beside the sidebar: the
 * system's field over the column, and under it what the query finds or,
 * with nothing typed, the recents, each drawn as the Stack's Search draws
 * it; a pick opens in Search's own detail column beside it, standing
 * selected, as Mail and Notes open a search's result, so the query, its
 * scope and its results stay. Note that both are read here, under one
 * column, so the first key typed swaps the column's rows rather than
 * building the column and its field anew, which dropped the keyboard.
 */
export function SearchListColumn() {
  const held = useContext(SearchWordsContext);

  if (held === undefined) throw new Error("An iPad's Search stands under SearchWordsProvider.");

  return <SearchColumnRows {...held} />;
}

/** What Search's middle column draws for its words: what the query finds, or the recents. */
function SearchColumnRows({ picked, pick, ...words }: SearchHeld) {
  const { query, setQuery, scope } = words;
  const opens = { beside: { picked, pick } };
  const found = useSearchScreen(words, opens);
  const recent = useRecentScreen(opens);
  const shown = query.trim() !== "" ? found : recent;

  // Note that the column names Search its own tab, as a tab's stack names its screens, because it stands outside every stack: a row's own acts, such as an agent's pull request, then open on Search's stack beside the results too, rather than on their own tab, which took the column away.
  return (
    <>
      <ListColumn
        view={<OwnTabContext value={IOS_TAB.SEARCH}>{shown.results}</OwnTabContext>}
        bar={{
          title: SEARCH_TITLE,
          search: { placeholder: searchPlaceholder(scope), text: query, onChange: setQuery },
        }}
      />
      <StatusQuestionAsk question={shown.status} />
      <StatusQuestionAsk question={shown.deletion} />
      {found.remind.sheet}
      {recent.remind.sheet}
    </>
  );
}

/**
 * Search's page on an iPad, beside its list in the middle column, while no
 * result stands open over it: the system's empty state, saying where a
 * result opens before anything is typed and that none is picked once
 * something is, as Notes' and Mail's empty detail stand; New task leading
 * its bar. Note that the result picked is let go each time it comes in
 * front again, as Back or a swipe from a result returns to it, so the list
 * stands nothing selected.
 */
function SearchPageScreen({ query, pick }: SearchHeld) {
  const detailBar = useDetailColumnBar(undefined);
  const build = useSplitBuild();
  const navigation = useNavigation<SearchRootNavigation>();
  const words = query.trim() === "" ? DETAIL_BEFORE_TYPED : DETAIL_NONE_PICKED;

  useFocusEffect(useCallback(() => pick(undefined), [pick]));

  // Note that the root keeps its navigation for the list column's picks and never lets it go, because the stack rests a root covered by two pages (`COVERED_SCREENS_REST`), which runs its effects' cleanups while it still stands under them, and a pick from there pushed over the old pages rather than replacing them. A root stands as long as its stack does, and the next one to mount keeps its own.
  useEffect(() => {
    dropStalePick(navigation);
    searchRoot = navigation;
  }, [navigation]);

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

/** What an iPad's Search holds above the system's split view: its words, and the result open in its detail. */
type SearchHeld = SearchWords & SearchPicked;

/** Search's query, scope, and pick, held above an iPad's split view for its list column; none elsewhere, where Search's root holds its own words. */
const SearchWordsContext = createContext<SearchHeld | undefined>(undefined);

/** Search's query and the scope it searches, as a root holds them. */
function useSearchWords(): SearchWords {
  const [query, setQuery] = useState("");
  const [chosen, setScope] = useState<SearchScope>(SEARCH_SCOPE.ALL);
  const inboxShown = useInboxShown();
  // Note that the Inbox's scope, chosen before the member turned the Inbox off, stands as All for the field and the results alike, since no scope offers it then.
  const scope = inboxShown || chosen !== SEARCH_SCOPE.INBOX ? chosen : SEARCH_SCOPE.ALL;

  return { query, setQuery, scope, setScope };
}

/** What an iPad's Search holds above the system's split view, so its query outlives a turn to another place and back, as Mail keeps its search, and the result open beside it stands selected. */
export function SearchWordsProvider({ children }: { readonly children: ReactNode }) {
  const [picked, pick] = useState<string | undefined>(undefined);

  return (
    <SearchWordsContext value={{ ...useSearchWords(), picked, pick }}>
      {children}
    </SearchWordsContext>
  );
}

/** The Search tab's root screen, under the Stack's bar, the query and its scope held here. */
export function SearchScreen() {
  const shared = useContext(SearchWordsContext);
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;

  // Note that every layout stands the face picker its Managers' rows open (`FaceAsking`).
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

/** Search's root holding its own query and scope, where nothing above it holds them, as on an iPhone. */
function SearchOwnRoot() {
  return <SearchStackScreen {...useSearchWords()} />;
}
