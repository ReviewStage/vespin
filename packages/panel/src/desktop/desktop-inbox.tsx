import { messageFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE, type AgentInboxMessagedView } from "@repo/features/agent-view";
import { inboxRowOf } from "@repo/features/inbox-digest";
import {
  holderRepository,
  holderTask,
  holderWorkspaceId,
  type InboxAnyHolder,
  type InboxHolderAgent,
  type InboxListed,
  NOTHING_HERE,
} from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import type { DescriptionMention } from "@repo/features/mention-link";
import type { NewLineMark } from "@repo/features/new-line-model";
import type { PagePlace } from "@repo/features/page-wire";
import { cardTitle } from "@repo/features/plain-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { CodeRef } from "@repo/features/task-wire";
import { placeOfTaskTarget, TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import { backToWords, readFailedWords } from "@repo/features/words";
import { EXPERIMENT, HOST_CAPABILITY } from "@repo/settings";
import { APP_COMMAND, type KeyedCommand } from "@repo/settings/shortcuts";
import {
  ERROR_STATE_PLACEMENT,
  ErrorState,
  FILL_ELEMENT,
  Fill,
  NOT_FOUND_THING,
  NotFound,
  TOOLBAR_CORNERS,
  TOOLBAR_INSET,
  Toolbar,
} from "@repo/ui";
import {
  agentTab,
  changesTab,
  pageTab,
  STRIP_TAB_KIND,
  type StripTab,
  sameTab,
  type ThreadStripTab,
} from "@repo/ui/tab-strip-model";
import { useQuery } from "@tanstack/react-query";
import { Predicate } from "effect";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useAppCommand } from "../app-commands.js";
import { AutomationDirectory } from "../automation-directory.js";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { unreadShown } from "../failure-report.js";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { besideItem } from "../inbox-item-links.js";
import { useInboxView } from "../inbox-route.js";
import { MemberDirectory } from "../member-directory.js";
import { HERE, placeAddress, ROUTE, THING } from "../places/pressed-address.js";
import { useInboxDoor } from "../places/routed-doors.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { SHORTCUT_SUBJECT, shortcutSubject, useShortcutTarget } from "../shortcut-target.js";
import { useNamedTask, useTaskListCollections, useTaskNames } from "../task-list-collections.js";
import { agentName } from "../tasks/agent-model.js";
import { OptionKeysContext, useOptionKeysIn } from "../tasks/inbox-ask-controls.js";
import {
  INBOX_COLUMNS,
  INBOX_VIEW,
  INBOX_VIEW_ITEMS,
  useInboxColumns,
} from "../tasks/inbox-columns.js";
import {
  FeedManagerThreadTab,
  FeedThreadsProvider,
  InboxFeed,
  InboxThreadTab,
  type ViewedThread,
} from "../tasks/inbox-feed.js";
import { InboxList, InboxListNote, InboxPaneEmpty } from "../tasks/inbox-list.js";
import { useInboxPager } from "../tasks/inbox-pager.js";
import { type InboxNewThread, InboxPane, type InboxPaneDoors } from "../tasks/inbox-pane.js";
import { useOpenManagerAsk } from "../tasks/manager-chat-ask.js";
import type { ThreadOpening } from "../tasks/manager-chat-tab.js";
import type { OpenFileLines } from "../tasks/mention-chip.js";
import { SkillFiles } from "../tasks/skill-chip.js";
import { COLUMN, pressTab, TAB_PRESS, type TabPressed } from "../tasks/tab-press.js";
import {
  type TasklessPlace,
  TaskMentions,
  type TaskMentionsValue,
  useHolderMentions,
} from "../tasks/task-mentions.js";
import { PULL_REQUEST_VIEW } from "../tasks/task-tab-model.js";
import { useAgentPullRequestAddress } from "../tasks/use-agent-pull-request.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { useInboxListing } from "../tasks/use-inbox-listing.js";
import { useNodOnOpen, useReadOnOpen } from "../tasks/use-inbox-read-marks.js";
import { useInboxItemOpenSpan, useInboxOpenSpan } from "../tasks/use-inbox-spans.js";
import { usePlainLinkNames } from "../tasks/use-link-standing.js";
import {
  OpenAddressesHere,
  type OpenAddressHere,
  placeOfMention,
  useLinkRouter,
} from "../tasks/use-open-link.js";
import type { FileReads, SidePanelControl, SidePanelTab } from "../tasks/use-side-panel.js";
import { type HeldTaskInboxControl, useInboxCardDrafts } from "../tasks/use-task-inbox.js";
import type { InboxChoice, TasksControl } from "../tasks/use-tasks-tab.js";
import { useCloudTerminalTab } from "../tasks/use-terminal-session.js";
import { appStateQuery, selectCapability, selectExperiment } from "../use-app-state.js";
import { AgentPane } from "./main-tabs.js";
import { PhoneHead } from "./phone-head.js";
import {
  SIDE_PANEL_HOLDER,
  SidePanel,
  type SidePanelDrawing,
  showPullRequest,
  taskCards,
  useColumnFocus,
  useSidePanelDrawing,
} from "./side-panel.js";
import { type TabViews, useTabViews } from "./strip-tabs.js";
import { taskCardOf } from "./task-card.js";

const ITEM_NOT_READ = readFailedWords("this item");

const BACK_TO_INBOX = backToWords("inbox");

const _nothing = (): void => undefined;

const NO_UNREAD: readonly StripTab[] = [];

const NO_OPEN_AGENTS: readonly string[] = [];

function useHeldWhile<Drawn>(holding: boolean, drawn: Drawn): Drawn {
  const held = useRef(drawn);
  const shown = holding ? held.current : drawn;
  useLayoutEffect(() => {
    held.current = shown;
  });

  return shown;
}

interface DesktopInboxProps {
  tasks: TasksControl;
  room?: ShellRoom;
  phoneStart?: React.ReactNode;
}

export const DesktopInbox = memo(function DesktopInbox(
  props: DesktopInboxProps,
): React.JSX.Element {
  const feed =
    useQuery({ ...appStateQuery, select: selectExperiment(EXPERIMENT.INBOX_FEED) }).data === true ||
    // PROTOTYPE: the archived dock's screenshots draw the feed.
    globalThis.sessionStorage?.getItem("archivedLook") != null;

  return feed ? <FeedInbox {...props} /> : <ListInbox {...props} />;
});

function FeedInbox({
  tasks,
  room = SHELL_ROOM.WIDE,
  phoneStart = null,
}: DesktopInboxProps): React.JSX.Element {
  const { groups, whole, marks, reading, failed, onRetry, named, chosen, chosenItem } =
    useInboxListing(tasks);

  const shownGroups = useMemo(
    () =>
      chosen === undefined ||
      groups.some(({ items }) => items.some((item) => item.id === chosen.item.id))
        ? groups
        : [...groups, { holder: chosen.holder, items: [chosen.item] }],
    [groups, chosen],
  );

  const shownWhole = useMemo(
    () =>
      chosenItem === undefined || whole.has(chosenItem.id)
        ? whole
        : new Map(whole).set(chosenItem.id, chosenItem),
    [whole, chosenItem],
  );

  const phone = room === SHELL_ROOM.NARROW;
  const { sidePanel } = tasks;
  const { onArea, focus, setFocus } = useColumnFocus(tasks.tabKeys, tasks.onTabKeysTaken);
  const drawing = useSidePanelDrawing(sidePanel);
  const views = useTabViews();
  const sideFocused = sidePanel.open && (focus === COLUMN.SIDE || sidePanel.fullScreen);
  const area = useRef<HTMLDivElement | null>(null);
  const optionKeys = useOptionKeysIn(area);

  const placeArea = useCallback(
    (element: HTMLDivElement | null) => {
      area.current = element;
      onArea(element);
    },
    [onArea],
  );

  const sideOptionKeys = sideFocused ? optionKeys : undefined;
  const feedKeys = useCallback(() => setFocus(COLUMN.MAIN), [setFocus]);
  const openedUnread = useRef(new Map<string, boolean>());
  const openedMarks = useRef(new Map<string, Map<string, NewLineMark>>());

  const viewThread = ({ tab, unread, mark }: ViewedThread) => {
    if (tab.kind === STRIP_TAB_KIND.INBOX_THREAD) openedUnread.current.set(tab.inboxThread, unread);

    if (tab.kind === STRIP_TAB_KIND.THREAD && mark !== undefined) {
      const byRoot = openedMarks.current.get(tab.manager) ?? new Map<string, NewLineMark>();
      byRoot.set(tab.thread, mark);
      openedMarks.current.set(tab.manager, byRoot);
    }

    pressTab(
      { sidePanel, mainTabs: tasks.mainTabs, onKeys: setFocus },
      { kind: TAB_PRESS.PANEL, tab },
    );
  };

  const openingOf = (tab: ThreadStripTab): ThreadOpening | undefined => {
    const byRoot = openedMarks.current.get(tab.manager);
    const mark = byRoot?.get(tab.thread);

    return mark === undefined ? undefined : { mark, taken: () => byRoot?.delete(tab.thread) };
  };

  const openTarget = (target: ToolTarget) => {
    if (target.kind !== TOOL_TARGET.TASK) return;

    if (target.agent === undefined) tasks.onShowTask(target.task);
    else tasks.onShowAgent(target.task, target.agent);
  };

  const head = (actions: React.ReactNode) =>
    phone ? (
      <PhoneHead
        place="inbox"
        start={phoneStart}
        title={INBOX_TITLE}
        titleReplayUnmasked
        end={actions}
        corners={TOOLBAR_CORNERS.FIT}
      />
    ) : (
      <Toolbar
        title={INBOX_TITLE}
        titleReplayUnmasked
        actions={actions}
        end={TOOLBAR_INSET.COLUMN}
      />
    );

  return (
    <LinkWorkspaceProvider value={tasks.workspace?.slug ?? tasks.workspace?.id}>
      <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
        <FeedThreadsProvider readerId={tasks.me} agents={named} tasks={tasks}>
          <div
            ref={placeArea}
            className="desktop-task relative flex min-h-0 flex-1"
            data-panel-open={String(sidePanel.open)}
            data-page="inbox"
          >
            <PageFind
              page={FIND_PAGE.INBOX}
              active={tasks.shown && !sideFocused}
              hidden={sidePanel.fullScreen}
            >
              <Fill as={FILL_ELEMENT.SECTION} aria-label={INBOX_TITLE}>
                <InboxFeed
                  tasks={tasks}
                  agents={named}
                  groups={shownGroups}
                  whole={shownWhole}
                  marks={marks}
                  reading={reading}
                  failed={failed}
                  onRetry={onRetry}
                  shown={tasks.shown}
                  workspaceId={tasks.workspace?.id}
                  focus={chosen?.item.id}
                  head={head}
                  phone={phone}
                  onViewThread={viewThread}
                  keysAside={sideFocused}
                  onFeedKeys={feedKeys}
                />
              </Fill>
            </PageFind>
            {drawing.panel !== undefined || sidePanel.toggleAsked ? (
              <SidePanel
                {...drawing}
                panel={drawing.panel ?? sidePanel}
                unread={NO_UNREAD}
                holder={SIDE_PANEL_HOLDER.INBOX}
                taskId=""
                workspaceId={tasks.workspace?.id}
                repository={null}
                pages={undefined}
                agents={named}
                openAgents={NO_OPEN_AGENTS}
                shownAgent={undefined}
                views={views}
                shown={tasks.shown}
                focused={sideFocused}
                onOpenTarget={openTarget}
                phone={phone ? { back: INBOX_TITLE, onBack: sidePanel.onToggle } : undefined}
                taskOfTab={tasks}
                thread={(tab) => (
                  <OptionKeysContext.Provider value={sideOptionKeys}>
                    <FeedManagerThreadTab
                      key={tab.thread}
                      tab={tab}
                      tasks={tasks}
                      agents={named}
                      opened={openingOf(tab)}
                    />
                  </OptionKeysContext.Provider>
                )}
                inboxThread={(tab) => (
                  <OptionKeysContext.Provider value={sideOptionKeys}>
                    <InboxThreadTab
                      key={tab.inboxThread}
                      itemId={tab.inboxThread}
                      groups={shownGroups}
                      whole={shownWhole}
                      unread={openedUnread.current.get(tab.inboxThread) ?? false}
                      tasks={tasks}
                      agents={named}
                      marks={marks}
                    />
                  </OptionKeysContext.Provider>
                )}
              />
            ) : null}
          </div>
        </FeedThreadsProvider>
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
}

function ListInbox({
  tasks,
  room = SHELL_ROOM.WIDE,
  phoneStart = null,
}: DesktopInboxProps): React.JSX.Element {
  const inbox = useInboxDoor(tasks);
  const links = usePlainLinkNames();
  const narrowedTask = useInboxView(tasks).narrowed;
  const narrowedTaskRow = useNamedTask(narrowedTask, tasks.typedNames);
  const collections = useTaskListCollections();
  const openManagerAsk = useOpenManagerAsk(tasks);
  const narrowedTaskName = narrowedTaskRow?.name;

  const {
    view,
    choices,
    openAutomation,
    failed,
    asked,
    settling,
    chosenTask,
    taskId,
    agents,
    live,
    liveScope,
    named,
    marks,
    standing,
    listedStanding,
    markable: unread,
    counts,
    list,
    listedRows,
    olderPages,
    steps,
    onPointing,
    chosen,
    chosenItem,
    filteredOut,
    search,
    searched,
    searchingService,
    missing,
    chosenFailed,
    onRetryChosen,
    reading,
    choose,
    clear,
    resolveItems,
    onRetry,
  } = useInboxListing(tasks, narrowedTask);

  const { onMarkAll, onMarkEach } = marks;

  const markAll = () =>
    (narrowedTask === undefined ? onMarkAll : onMarkEach)(
      listedStanding.flatMap(({ items }) => items),
    );

  useAppCommand(APP_COMMAND.MARK_INBOX_READ, tasks.shown && unread ? markAll : undefined);
  const phone = room === SHELL_ROOM.NARROW;
  const { onSingle } = view;

  const columns = useInboxColumns(
    chosen?.item.id ?? (missing || chosenFailed ? asked?.itemId : undefined),
    { onClear: clear, onSingle },
  );

  const timeOpen = useInboxItemOpenSpan(chosen?.item.id, live.read);
  useInboxOpenSpan(listedRows.length);

  const open = (listed: InboxListed<InboxAnyHolder>) => {
    if (openManagerAsk(listed.item)) return;

    timeOpen(listed.item.id);
    choose(listed);
    columns.onOpen(listed.item.id);
  };

  const { onMark: markItem } = marks;

  const step = (listed: InboxListed<InboxAnyHolder>) => {
    timeOpen(listed.item.id);
    choose(listed);
    columns.onStep();
  };

  const pager = useInboxPager(steps, list, chosen?.item.id, step, { shown: tasks.shown });
  const place = chosen === undefined ? undefined : answerPlace(chosen.holder, tasks);
  const chosenWorkspaceId = chosen === undefined ? undefined : holderWorkspaceId(chosen.holder);

  const chosenLinkWorkspace =
    chosenWorkspaceId === undefined
      ? (tasks.workspace?.slug ?? tasks.workspace?.id)
      : (tasks.workspaces.find((each) => each.id === chosenWorkspaceId)?.slug ?? chosenWorkspaceId);

  const taskNames = useTaskNames(tasks.typedNames);

  const { startInboxThread } = agents;

  const newThread: InboxNewThread | undefined = tasks.signedIn
    ? startedThreads(startInboxThread, (item, itemId) => {
        const taskId =
          (chosen?.item.id === item.id ? holderTask(chosen.holder)?.id : undefined) ??
          holderTask(
            standing.find(({ items }) => items.some((each) => each.id === item.id))?.holder,
          )?.id ??
          (tasks.agentsCarried ? collections.agents.get(item.agentId)?.taskId : undefined) ??
          undefined;

        inbox.choose(
          taskId === undefined
            ? { itemId, opened: true }
            : { taskId, itemAgentId: item.agentId, itemId, opened: true },
        );
      })
    : undefined;

  const listedWorkspace = tasks.workspace;
  const { sidePanel } = tasks;
  const { onArea, focus, setFocus } = useColumnFocus(tasks.tabKeys, tasks.onTabKeysTaken);

  const onPressTab = (pressed: TabPressed) =>
    pressTab({ sidePanel, mainTabs: tasks.mainTabs, onKeys: setFocus }, pressed);

  const openPanelTab = (tab: SidePanelTab, at?: PagePlace) =>
    onPressTab({ kind: TAB_PRESS.PANEL, tab, place: at });

  const openFile = (ref: CodeRef, commit: string | undefined, reads?: FileReads) =>
    onPressTab({ kind: TAB_PRESS.FILE, ref, commit, reads });

  const openMentionedFile = (path: string, lines: OpenFileLines | undefined) =>
    openFile(fileRef(path, lines), lines?.commit, agentFileReads(chosen?.holder));

  const { heldIds } = agents;
  const router = useLinkRouter();
  const agentPullRequestOf = useAgentPullRequestAddress();

  const openHere: OpenAddressHere = (address) => {
    const routed = besideItem(address, {
      kind: HERE.INBOX_ITEM,
      chosen: chosen !== undefined,
      taskId,
      workspaceId: chosenTask?.workspaceId,
      repository: chosenTask?.repository ?? null,
      agentIds: named.agentIds,
      heldIds,
    });

    if (routed.kind === ROUTE.GO) {
      const { place: at } = routed.link;

      if (at.kind !== LINK_DESTINATION.AGENT || at.taskId === undefined) return false;
      tasks.onShowAgent(at.taskId, at.agentId);

      return true;
    }

    if (routed.kind !== ROUTE.BESIDE) return false;
    const { thing } = routed;

    switch (thing.kind) {
      case THING.FILE: {
        const ref = fileRef(thing.path, thing.lines);

        if (thing.repository === undefined) {
          openFile(ref, thing.lines?.commit);

          return true;
        }

        if (place === undefined) return false;
        const { repository } = thing;
        const reads = { place: { workspaceId: place.workspaceId, repository }, repository };
        openFile(ref, thing.lines?.commit, reads);

        return true;
      }

      case THING.PAGE:
        openPanelTab(pageTab(thing.pageId), thing.place);

        return true;
      case THING.CHANGES: {
        const pullRequest = agentPullRequestOf(thing.agentId);

        if (pullRequest === undefined) return false;
        openPanelTab(changesTab(pullRequest));

        return true;
      }

      case THING.PULL_REQUEST:
        showPullRequest(
          { ...sidePanel, onOpen: openPanelTab },
          thing.pullRequest,
          PULL_REQUEST_VIEW.CONVERSATION,
        );

        return true;
      case THING.THREAD: {
        const pullRequest = agentPullRequestOf(thing.agentId);

        if (pullRequest === undefined) return false;
        showPullRequest({ ...sidePanel, onOpen: openPanelTab }, pullRequest, thing.view);
        tasks.onRevealThread(pullRequest, { threadId: thing.threadId, view: thing.view });

        return true;
      }

      case THING.INBOX_ITEM: {
        const { itemId, taskId: holder, agentId } = thing;

        if (holder !== taskId && !collections.tasks.has(holder)) return false;

        const choice: InboxChoice = {
          taskId: holder,
          ...(agentId === undefined ? undefined : { itemAgentId: agentId }),
          itemId,
          opened: true,
        };

        inbox.choose(choice);

        return true;
      }

      case THING.WORKER:
        return false;
    }
  };

  const openPlaceHere = (at: LinkDestination, elsewhere: () => void) => {
    if (!openHere(placeAddress({ workspace: "", place: at }, router))) elsewhere();
  };

  const openMention = (mention: DescriptionMention) =>
    openPlaceHere(placeOfMention(mention), () => tasks.onShowMention(mention));

  const mentions = useHolderMentions(
    chosen?.holder,
    chosenLinkWorkspace,
    { pages: view.pages, agents: named },
    { tasks: taskNames, models: named.models },
    { onOpenTask: openMention, onOpenFile: openMentionedFile },
  );

  const drawing = useSidePanelDrawing(sidePanel);
  const views = useTabViews();
  const sideFocused = sidePanel.open && (focus === COLUMN.SIDE || sidePanel.fullScreen);

  const opened =
    tasks.shown && !sidePanel.fullScreen && columns.shown !== INBOX_COLUMNS.LIST
      ? chosen
      : undefined;

  useReadOnOpen({
    shown: opened?.item,
    chosen: chosen?.item,
    active: tasks.shown && !sideFocused,
    marks,
  });

  const panelAgent =
    sideFocused &&
    sidePanel.tab !== undefined &&
    !Predicate.isString(sidePanel.tab) &&
    sidePanel.tab.kind === STRIP_TAB_KIND.TRANSCRIPT
      ? sidePanel.tab.transcript
      : undefined;

  const openInTask = (): (() => void) | undefined => {
    if (!tasks.shown) return undefined;

    if (panelAgent !== undefined && taskId !== undefined) {
      return () => tasks.onShowAgent(taskId, panelAgent);
    }

    const task = holderTask(opened?.holder);

    if (task === undefined) return undefined;

    return () => tasks.onShowTask(task.id);
  };

  useAppCommand(APP_COMMAND.OPEN_IN_TASK, openInTask());

  const openedTask = holderTask(opened?.holder);

  const opensInTask =
    !tasks.shown || (panelAgent !== undefined && taskId !== undefined) || openedTask === undefined
      ? undefined
      : shortcutSubject(SHORTCUT_SUBJECT.TASK, openedTask.id);

  useShortcutTarget(opensInTask, OPEN_IN_TASK_KEYS);
  const { pages } = view;
  const { onTaskAgents } = view;
  const taskAgents = agents.agents;
  useEffect(() => {
    if (taskId === undefined || taskAgents === undefined) return;
    onTaskAgents(
      taskId,
      taskAgents.map((agent) => agent.id),
      heldIds,
    );
  }, [taskId, taskAgents, heldIds, onTaskAgents]);

  const itemPane = (listed: InboxListed<InboxAnyHolder>, item: InboxItem) => (
    <OpenAddressesHere value={openHere}>
      <SkillFiles
        source={agents.readSkills}
        onOpen={(skill) => {
          if (place !== undefined) openMentionedFile(skill.path, undefined);
        }}
      >
        <LinkWorkspaceProvider value={chosenLinkWorkspace}>
          <TaskMentions value={mentions}>
            <DraftedInboxPane
              holder={listed.holder}
              item={item}
              control={live}
              scope={liveScope}
              opened={opened}
              readerId={tasks.me}
              agents={named}
              hidden={columns.shown === INBOX_COLUMNS.LIST}
              onBack={columns.onBack}
              pager={columns.shown === INBOX_COLUMNS.ITEM ? pager : undefined}
              newThread={newThread}
              phone={
                phone
                  ? {
                      onShowPanel: sidePanel.open ? undefined : sidePanel.onToggle,
                      narrowedTask:
                        narrowedTask === undefined ? undefined : (narrowedTaskName ?? "Task"),
                    }
                  : undefined
              }
              doors={{
                ...paneDoors(tasks, listed.holder, { panelFor: taskId, openPlace: openPlaceHere }),
                onMark: (each, unread) => markItem(inboxRowOf(each), unread),
                onClose: resolveItems,
                onRemind: marks.onRemind,
                keys: opened?.item.id === listed.item.id && !sideFocused,
              }}
            />
          </TaskMentions>
        </LinkWorkspaceProvider>
      </SkillFiles>
    </OpenAddressesHere>
  );

  const heldPanel = useHeldWhile(
    settling,
    drawing.panel !== undefined || sidePanel.toggleAsked ? (
      <OpenAddressesHere value={openHere}>
        <LinkWorkspaceProvider value={chosenLinkWorkspace}>
          <InboxSidePanel
            tasks={tasks}
            openPlace={openPlaceHere}
            drawing={{ ...drawing, panel: drawing.panel ?? sidePanel }}
            focused={sideFocused}
            taskId={taskId}
            repository={chosenTask?.repository ?? null}
            pages={pages}
            agents={named}
            views={views}
            mentions={mentions}
            phone={
              room === SHELL_ROOM.NARROW && chosen !== undefined
                ? { back: cardTitle(chosen.item.title, links), onBack: sidePanel.onToggle }
                : undefined
            }
          />
        </LinkWorkspaceProvider>
      </OpenAddressesHere>
    ) : null,
  );

  return (
    <LinkWorkspaceProvider value={listedWorkspace?.slug ?? listedWorkspace?.id}>
      <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
        <AutomationDirectory workspace={tasks.workspace} wanted onOpen={openAutomation}>
          <div
            ref={onArea}
            className="desktop-task relative flex min-h-0 flex-1"
            data-panel-open={String(sidePanel.open)}
            data-page="inbox"
          >
            <PageFind
              page={FIND_PAGE.INBOX}
              active={tasks.shown && !sideFocused}
              hidden={sidePanel.fullScreen}
            >
              <div className={INBOX_VIEW} ref={columns.ref} data-columns={columns.shown}>
                <InboxList
                  view={list}
                  chosen={chosen?.item.id}
                  columns={columns.shown}
                  rows={columns.rows}
                  head={{
                    shown: tasks.shown && !sidePanel.fullScreen,
                    view: narrowedTask === undefined ? choices : undefined,
                    order: narrowedTask === undefined ? choices : undefined,
                    search,
                    phone:
                      room === SHELL_ROOM.NARROW
                        ? {
                            start: phoneStart,
                            readAll: { unread, onMarkAll: markAll },
                          }
                        : undefined,
                    readAll:
                      room === SHELL_ROOM.NARROW || narrowedTask !== undefined
                        ? undefined
                        : { unread, onMarkAll: markAll },
                    task:
                      narrowedTask === undefined
                        ? undefined
                        : {
                            name: narrowedTaskName,
                            status: narrowedTaskRow?.status,
                            onClear: inbox.widen,
                          },
                  }}
                  models={named.models}
                  readerId={tasks.me}
                  note={
                    <InboxListNote
                      failed={failed}
                      reading={reading}
                      readingOlder={olderPages?.reading}
                      onRetryOlder={olderPages?.onRetry}
                      empty={listedRows.length === 0}
                      alone={columns.shown === INBOX_COLUMNS.LIST}
                      filteredOut={filteredOut ? choices : undefined}
                      counts={counts}
                      onList={columns.onList}
                      onRetry={onRetry}
                      searched={searched}
                      searching={searchingService}
                      none={narrowedTask === undefined ? undefined : NOTHING_HERE}
                    />
                  }
                  onChoose={open}
                  onMark={(listed, unread, saying) => markItem(listed.item, unread, saying)}
                  onClose={resolveItems}
                  onRemind={marks.onRemind}
                  onPointing={onPointing}
                  onAtEnd={olderPages?.onAtEnd}
                />
                {chosen === undefined || chosenItem === undefined ? (
                  <section
                    className={INBOX_VIEW_ITEMS}
                    hidden={
                      missing || chosenFailed
                        ? columns.shown === INBOX_COLUMNS.LIST
                        : columns.shown !== INBOX_COLUMNS.BOTH
                    }
                  >
                    <Toolbar />
                    {missing ? (
                      <NotFound
                        replayUnmasked
                        thing={NOT_FOUND_THING.INBOX_ITEM}
                        action={
                          columns.onBack === undefined
                            ? undefined
                            : { label: BACK_TO_INBOX, onClick: columns.onBack }
                        }
                      />
                    ) : chosenFailed ? (
                      <ErrorState
                        failure={unreadShown(FAILURE_SURFACE.INBOX_ITEM_READ)}
                        placement={ERROR_STATE_PLACEMENT.CENTERED}
                        onRetry={onRetryChosen}
                      >
                        {ITEM_NOT_READ}
                      </ErrorState>
                    ) : failed || reading || filteredOut || searched !== undefined ? null : (
                      <InboxPaneEmpty
                        listed={listedRows.length}
                        none={narrowedTask === undefined ? undefined : NOTHING_HERE}
                      />
                    )}
                  </section>
                ) : (
                  itemPane(chosen, chosenItem)
                )}
              </div>
            </PageFind>
            {heldPanel}
          </div>
        </AutomationDirectory>
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
}

const INBOX_TITLE = "Inbox";

const OPEN_IN_TASK_KEYS: readonly KeyedCommand[] = [APP_COMMAND.OPEN_IN_TASK];

function DraftedInboxPane({
  control,
  scope,
  opened,
  readerId,
  ...pane
}: Omit<React.ComponentProps<typeof InboxPane>, "control"> & {
  control: HeldTaskInboxControl;
  scope: Parameters<typeof useInboxCardDrafts>[1];
  opened: InboxListed<InboxAnyHolder> | undefined;
  readerId: string | undefined;
}): React.JSX.Element {
  const live = { ...control, ...useInboxCardDrafts(control, scope) };
  useNodOnOpen({ shown: opened, readerId, control: live });

  return <InboxPane {...pane} control={live} />;
}

export function startedThreads(
  start: AgentsControl["startInboxThread"],
  onStarted: (item: InboxItem, itemId: string) => void,
): InboxNewThread {
  return {
    onStart: (item, begun) =>
      start({
        agentId: item.agentId,
        text: begun.text,
        ...(begun.attachments.length === 0 ? undefined : { attachments: begun.attachments }),
        clientKey: begun.clientKey,
        ...(begun.instantIn === undefined
          ? undefined
          : { from: { itemId: item.id, ...begun.instantIn } }),
      })
        .catch(
          (): AgentInboxMessagedView => ({
            failure: AGENT_CALL_FAILURE.UNANSWERED,
          }),
        )
        .then((answer) => {
          if ("failure" in answer) {
            return {
              words: messageFailureWords(answer.failure),
              unheard: answer.failure === AGENT_CALL_FAILURE.UNANSWERED,
            };
          }

          onStarted(item, answer.item.id);

          return undefined;
        }),
  };
}

function fileRef(path: string, lines: OpenFileLines | undefined): CodeRef {
  return lines === undefined
    ? { path }
    : { path, startLine: lines.startLine, endLine: lines.endLine };
}

function answerPlace(holder: InboxAnyHolder, tasks: TasksControl): TasklessPlace | undefined {
  const workspaceId = holderWorkspaceId(holder);
  const repository = holderRepository(holder);

  if (repository === null) return undefined;

  const workspace = tasks.workspaces.find((each) => each.id === workspaceId)?.slug ?? workspaceId;

  return { workspace, workspaceId, repository };
}

function agentFileReads(holder: InboxAnyHolder | undefined): FileReads | undefined {
  if (holder === undefined || "task" in holder) return undefined;
  const { workspaceId, repository } = holder.agent;

  return repository === null ? undefined : { place: { workspaceId, repository }, repository };
}

function InboxSidePanel({
  tasks,
  openPlace,
  drawing,
  focused,
  taskId,
  repository,
  pages,
  agents,
  views,
  mentions,
  phone,
}: {
  tasks: TasksControl;
  openPlace: (place: LinkDestination, elsewhere: () => void) => void;
  drawing: SidePanelDrawing & { panel: SidePanelControl };
  focused: boolean;
  taskId: string | undefined;
  repository: string | null;
  pages: TasksControl["inboxView"]["pages"];
  agents: AgentsControl;
  views: TabViews;
  mentions: TaskMentionsValue | undefined;
  phone: { readonly back: string; readonly onBack: () => void } | undefined;
}): React.JSX.Element {
  const { panel } = drawing;
  const cloudTerminalTab = useCloudTerminalTab();

  const terminals =
    useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.TERMINALS) }).data ===
    true;

  const openTarget = (target: ToolTarget) => {
    switch (target.kind) {
      case TOOL_TARGET.PAGE:
        return panel.onOpen(pageTab(target.page));
      case TOOL_TARGET.TASK:
        return openPlace(placeOfTaskTarget(target), () =>
          target.agent === undefined
            ? tasks.onShowTask(target.task)
            : tasks.onShowAgent(target.task, target.agent),
        );
      case TOOL_TARGET.AGENT: {
        const { agent } = target;

        if (taskId === undefined) return;

        return openPlace({ kind: LINK_DESTINATION.AGENT, taskId: taskId, agentId: agent }, () =>
          tasks.onShowAgent(taskId, agent),
        );
      }

      case TOOL_TARGET.DESCRIPTION:
        if (taskId === undefined) return;

        return openPlace({ kind: LINK_DESTINATION.TASK, taskId: taskId }, () =>
          tasks.onShowTask(taskId),
        );
      case TOOL_TARGET.INBOX:
      case TOOL_TARGET.PULL_REQUEST:
        return;
    }
  };

  const listedTask = useNamedTask(taskId, tasks.typedNames);

  const cards = taskCards({
    agents,
    held: views.held,
    chosen: (opened) =>
      !Predicate.isString(opened) &&
      opened.kind === STRIP_TAB_KIND.AGENT &&
      panel.tab !== undefined &&
      !Predicate.isString(panel.tab) &&
      panel.tab.kind === STRIP_TAB_KIND.TRANSCRIPT
        ? panel.tab.transcript === opened.agent
        : panel.tab !== undefined && sameTab(opened, panel.tab),
    pages: taskId === undefined ? undefined : { taskId },
    task:
      listedTask === undefined
        ? undefined
        : {
            name: listedTask.name,
            status: listedTask.status,
            card: taskCardOf(tasks, listedTask, undefined),
          },
  });

  const transcript = (agentId: string) => {
    const agent = agents.agents?.find((each) => each.id === agentId);

    return (
      <AgentPane
        label={agent === undefined ? undefined : agentName(agent, agents.models)}
        tabbed={false}
        tab={agentTab(agentId)}
        agents={agents}
        shown={tasks.shown}
        views={views}
        onOpenDelegation={(agent, callId, _task, status) => {
          views.onWorkerStatus(callId, status);

          if (taskId !== undefined) tasks.onShowAgent(taskId, agent);
        }}
        onOpenPullRequest={(pullRequest) =>
          showPullRequest(panel, pullRequest, PULL_REQUEST_VIEW.CONVERSATION)
        }
        onOpenTarget={openTarget}
        cards={cards}
      />
    );
  };

  return (
    <TaskMentions value={mentions}>
      <SidePanel
        {...drawing}
        unread={NO_UNREAD}
        holder={SIDE_PANEL_HOLDER.INBOX}
        taskId={taskId ?? ""}
        workspaceId={listedTask?.workspaceId}
        repository={repository}
        pages={pages}
        agents={agents}
        openAgents={NO_OPEN_AGENTS}
        shownAgent={undefined}
        views={views}
        shown={tasks.shown}
        focused={focused}
        onOpenTarget={openTarget}
        transcript={taskId === undefined ? undefined : transcript}
        transcriptDoors={
          taskId === undefined
            ? undefined
            : {
                onOpenInTask: (agentId) => tasks.onShowAgent(taskId, agentId),
                onOpenTerminal: terminals
                  ? (agentId) => tasks.onShowPanelTab(taskId, cloudTerminalTab(agentId))
                  : undefined,
              }
        }
        phone={phone}
        taskOfTab={tasks}
      />
    </TaskMentions>
  );
}

export function paneDoors(
  tasks: TasksControl,
  holder: InboxAnyHolder,
  seams: {
    panelFor: string | undefined;
    openPlace: (place: LinkDestination, elsewhere: () => void) => void;
  },
): InboxPaneDoors {
  if (!("task" in holder)) return agentPaneDoors(tasks, holder.agent);
  const { task } = holder;

  const openAgent = (taskId: string, agentId: string) =>
    seams.openPlace({ kind: LINK_DESTINATION.AGENT, taskId: taskId, agentId }, () =>
      tasks.onShowAgent(taskId, agentId),
    );

  const openTask = (taskId: string) =>
    seams.openPlace({ kind: LINK_DESTINATION.TASK, taskId: taskId }, () => tasks.onSelect(taskId));

  return {
    tasks,
    onOpenHolder: () => tasks.onShowTask(task.id),
    taskCard: taskCardOf({ ...tasks, onShowAgent: openAgent, onSelect: openTask }, task, undefined),
    onOpenAgent: (agentId) => openAgent(task.id, agentId),
    code: {
      repository: task.repository,
      place: { taskId: task.id },
      onOpenFile: (ref, commit) =>
        seams.panelFor === task.id
          ? pressTab({ ...tasks, onKeys: tasks.onTabKeys }, { kind: TAB_PRESS.FILE, ref, commit })
          : tasks.onShowFile(task.id, ref, commit),
    },
  };
}

function agentPaneDoors(tasks: TasksControl, agent: InboxHolderAgent): InboxPaneDoors {
  const { repository, workspaceId } = agent;
  const openAgent = (agentId: string) => tasks.agentView.onOpen(agentId);

  return {
    tasks,
    onOpenHolder: () => openAgent(agent.id),
    taskCard: undefined,
    onOpenAgent: openAgent,
    code: {
      repository,
      place: repository === null ? undefined : { workspaceId, repository },
      onOpenFile: (ref, commit) => {
        if (repository === null) return;
        const reads = { place: { workspaceId, repository }, repository };
        pressTab(
          { ...tasks, onKeys: tasks.onTabKeys },
          { kind: TAB_PRESS.FILE, ref, commit, reads },
        );
      },
    },
  };
}
