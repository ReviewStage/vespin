import type { NumberedAddress } from "@repo/features/link-grammar";
import type { MentionLines } from "@repo/features/mention-link";
import type { NewLineMark } from "@repo/features/new-line-model";
import type { PagePlace } from "@repo/features/page-wire";
import { TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { FacesAtRest, FILL_ELEMENT, Fill, SideSplit, Toolbar, useSideSplit } from "@repo/ui";
import {
  type InboxThreadStripTab,
  pageTab,
  STRIP_TAB_KIND,
  type ThreadStripTab,
  threadTab,
} from "@repo/ui/tab-strip-model";
import { Predicate } from "effect";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { useInboxMailThread } from "../inbox-route.js";
import { MemberDirectory } from "../member-directory.js";
import { HERE } from "../places/pressed-address.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { useSteadyDoor } from "../steady-door.js";
import { AddressesOpenHere } from "../tasks/addresses-open-here.js";
import { OptionKeysContext, useOptionKeysIn } from "../tasks/inbox-ask-controls.js";
import {
  FeedManagerThreadTab,
  FeedThreadDoneKey,
  FeedThreadsProvider,
  InboxThreadTab,
  type ViewedThread,
} from "../tasks/inbox-feed.js";
import type { FocusStanding } from "../tasks/inbox-focus.js";
import { sameEntries, sameFields, sameSet, useKept } from "../tasks/kept-draws.js";
import { LaterList, laterOpener } from "../tasks/later-list.js";
import type { ThreadOpening } from "../tasks/manager-chat-tab.js";
import {
  type OpenedThread,
  ThreadDoorsProvider,
  ThreadSlackMark,
} from "../tasks/manager-chat-threads.js";
import type { OpenFileLines } from "../tasks/mention-chip.js";
import {
  OpenSkillFileProvider,
  type SkillFileAsk,
  skillFilePressed,
} from "../tasks/open-skill-file.js";
import { ChosenPageAsk } from "../tasks/page-ask-dock.js";
import { COLUMN, pressTab, TAB_PRESS, type TabPressed } from "../tasks/tab-press.js";
import { PULL_REQUEST_VIEW, THREAD_PANE_WIDTH } from "../tasks/task-tab-model.js";
import { useInboxListing } from "../tasks/use-inbox-listing.js";
import { openPullRequestsHere, useOpenPlace } from "../tasks/use-open-link.js";
import type { FileReads, SidePanelTab } from "../tasks/use-side-panel.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { CatchUpHead } from "./catch-up-head.js";
import { InboxThreadHead } from "./inbox-thread-head.js";
import {
  INBOX_HEAD_VIEW,
  INBOX_VIEW_WORDS,
  InboxViewPanes,
  InboxViews,
  useInboxView,
} from "./inbox-views.js";
import type { TaskHeadBack } from "./phone-head.js";
import {
  SIDE_PANEL_HOST,
  SidePanel,
  showPullRequest,
  useColumnFocus,
  useSidePanelDrawing,
} from "./side-panel.js";
import { useTabViews } from "./strip-tabs.js";
import { THREAD_PANE_WORDS, ThreadPane } from "./thread-pane.js";

const THREAD_PANE_FEED_MIN = 400;

type InboxPaneTab = ThreadStripTab | InboxThreadStripTab;

function paneKey(tab: InboxPaneTab): string {
  return tab.kind === STRIP_TAB_KIND.THREAD ? tab.thread : tab.inboxThread;
}

interface DesktopInboxProps {
  tasks: TasksControl;
  room?: ShellRoom;
  away?: TaskHeadBack | undefined;
}

type TasksField = TasksControl[keyof TasksControl];

function sameNested(a: TasksField, b: TasksField): boolean {
  if (a === b) return true;

  if (a instanceof Map && b instanceof Map) return sameEntries(a, b);

  if (a instanceof Set && b instanceof Set) return sameSet(a, b);

  return Predicate.isObject(a) && Predicate.isObject(b) && sameFields(a, b);
}

function sameTasks(a: TasksControl, b: TasksControl): boolean {
  const ours: readonly (readonly [string, TasksField])[] = Object.entries(a);
  const theirs: ReadonlyMap<string, TasksField> = new Map(Object.entries(b));

  return (
    ours.length === theirs.size &&
    ours.every(([key, value]) => theirs.has(key) && sameNested(value, theirs.get(key)))
  );
}

export const DesktopInbox = memo(function DesktopInbox({
  tasks,
  room = SHELL_ROOM.WIDE,
  away,
}: DesktopInboxProps): React.JSX.Element {
  const drawn = useKept(tasks, sameTasks);

  return <DrawnInbox tasks={drawn} room={room} away={away} />;
});

const DrawnInbox = memo(function DrawnInbox({
  tasks,
  room,
  away,
}: DesktopInboxProps & { room: ShellRoom }): React.JSX.Element {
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
  const [paneTab, setPaneTab] = useState<InboxPaneTab | undefined>(undefined);
  const [threadWidth, setThreadWidth] = useState<number | undefined>(undefined);
  const [expandedPane, setExpandedPane] = useState<string | undefined>(undefined);
  const shownPane = paneTab === undefined ? undefined : paneKey(paneTab);
  const threadExpanded = shownPane !== undefined && expandedPane === shownPane;
  useLayoutEffect(() => {
    if (shownPane === undefined) setExpandedPane(undefined);
  }, [shownPane]);

  const { onArea, focus, setFocus } = useColumnFocus(tasks.tabKeys, tasks.takeTabKeys);

  const measured = useSideSplit({
    open: paneTab !== undefined,
    expanded: threadExpanded,
    width: threadWidth,
    bounds: THREAD_PANE_WIDTH,
    mainMin: THREAD_PANE_FEED_MIN,
    label: THREAD_PANE_WORDS.RESIZE,
    onResize: setThreadWidth,
  });

  const split =
    phone && measured.open ? { ...measured, alone: true, crowded: true, sideHeld: true } : measured;

  const drawing = useSidePanelDrawing(sidePanel);
  const sideFocused = sidePanel.open && (focus === COLUMN.SIDE || sidePanel.fullScreen);
  const threadFocused = split.open && !sideFocused && split.sideHeld;
  const views = useTabViews();
  const area = useRef<HTMLDivElement | null>(null);
  const optionKeys = useOptionKeysIn(area);

  const placeArea = useCallback(
    (element: HTMLDivElement | null) => {
      area.current = element;
      const left = onArea(element);

      return () => {
        area.current = null;
        left?.();
      };
    },
    [onArea],
  );

  const sideOptionKeys = threadFocused ? optionKeys : undefined;
  const feedKeys = useCallback(() => setFocus(COLUMN.MAIN), [setFocus]);
  const openedUnread = useRef(new Map<string, boolean>());
  const openedMarks = useRef(new Map<string, Map<string, NewLineMark>>());

  const mailThread = useInboxMailThread();
  const viewChoice = useInboxView(chosen?.item.id, mailThread, phone);
  const { view, onTurn: setView } = viewChoice;
  const openPlace = useOpenPlace();

  const onPressTab = (pressed: TabPressed) =>
    pressTab({ sidePanel, mainTabs: tasks.mainTabs, onKeys: setFocus }, pressed);

  const openPanelTab = (tab: SidePanelTab, at?: PagePlace) =>
    onPressTab({ kind: TAB_PRESS.PANEL, tab, place: at });

  const openPullRequest = useSteadyDoor((pullRequest: NumberedAddress) =>
    showPullRequest(
      { ...sidePanel, onOpen: openPanelTab },
      pullRequest,
      PULL_REQUEST_VIEW.CONVERSATION,
    ),
  );

  const openPageBeside = useSteadyDoor((page: string, at: PagePlace) =>
    openPanelTab(pageTab(page), at),
  );

  const openFile = useSteadyDoor(
    (path: string, lines: OpenFileLines | undefined, reads: FileReads) =>
      onPressTab({
        kind: TAB_PRESS.FILE,
        ref:
          lines === undefined
            ? { path }
            : { path, startLine: lines.startLine, endLine: lines.endLine },
        commit: lines?.commit,
        reads,
      }),
  );

  const workspaceId = tasks.workspace?.id;

  const openSkillFile = useSteadyDoor((skill: SkillFileAsk) => onPressTab(skillFilePressed(skill)));

  const openGitHubFile = useSteadyDoor(
    (path: string, lines: MentionLines | undefined, repository: string) => {
      if (workspaceId === undefined) return;
      openFile(path, lines, { place: { workspaceId, repository }, repository });
    },
  );

  const openHere = useSteadyDoor(
    openPullRequestsHere(
      {
        kind: HERE.INBOX_ITEM,
        taskId: undefined,
        workspaceId,
        repository: null,
        agentIds: undefined,
        heldIds: undefined,
      },
      openPullRequest,
      openPageBeside,
      openGitHubFile,
    ),
  );

  const openTarget = (target: ToolTarget) => {
    if (target.kind !== TOOL_TARGET.TASK) return;

    if (target.agent === undefined) tasks.onShowTask(target.task);
    else tasks.onShowAgent(target.task, target.agent);
  };

  const openOnly = useCallback(
    (tab: InboxPaneTab) => {
      setPaneTab(tab);
      setFocus(COLUMN.MAIN);
    },
    [setFocus],
  );

  const viewThread = useCallback(
    ({ tab, unread }: ViewedThread) => {
      openedUnread.current.set(tab.inboxThread, unread);
      openOnly(tab);
    },
    [openOnly],
  );

  const openManagerThread = useCallback(
    ({ agentId, root, mark }: OpenedThread) => {
      if (mark !== undefined) {
        const byRoot = openedMarks.current.get(agentId) ?? new Map<string, NewLineMark>();
        byRoot.set(root, mark);
        openedMarks.current.set(agentId, byRoot);
      }

      openOnly(threadTab(root, agentId));
    },
    [openOnly],
  );

  const closeThread = useCallback(() => {
    setPaneTab(undefined);
    setFocus(COLUMN.MAIN);
  }, [setFocus]);

  const toggleAsked = sidePanel.toggleAsked;
  const answerToggle = sidePanel.onToggleAskedAnswered;
  useLayoutEffect(() => {
    if (drawing.panel === undefined && toggleAsked) answerToggle();
  }, [drawing.panel, toggleAsked, answerToggle]);

  useAppCommand(
    APP_COMMAND.CLOSE_THREAD,
    split.open && tasks.shown && !sideFocused ? closeThread : undefined,
  );

  const shownThread = paneTab?.kind === STRIP_TAB_KIND.THREAD ? paneTab.thread : undefined;

  const threadDoors = useMemo(
    () => ({ open: shownThread, onOpen: openManagerThread }),
    [shownThread, openManagerThread],
  );

  const openingOf = (tab: ThreadStripTab): ThreadOpening | undefined => {
    const byRoot = openedMarks.current.get(tab.manager);
    const mark = byRoot?.get(tab.thread);

    return mark === undefined ? undefined : { mark, taken: () => byRoot?.delete(tab.thread) };
  };

  const title =
    view === INBOX_HEAD_VIEW.LATER
      ? INBOX_VIEW_WORDS[INBOX_HEAD_VIEW.LATER]
      : INBOX_VIEW_WORDS.INBOX;

  const head = phone ? (
    <CatchUpHead workspaceId={workspaceId} choice={viewChoice} shown={tasks.shown} away={away} />
  ) : (
    <Toolbar
      title={title}
      actions={<InboxViews choice={viewChoice} open={tasks.shown} later={{ workspaceId }} />}
    />
  );

  const phoneHead = phone
    ? (standing: FocusStanding) => (
        <CatchUpHead
          workspaceId={workspaceId}
          choice={viewChoice}
          shown={tasks.shown}
          away={away}
          standing={standing}
        />
      )
    : undefined;

  const openLater = laterOpener({
    listed: (itemId) => shownGroups.some(({ items }) => items.some(({ id }) => id === itemId)),
    onThread: (tab) =>
      tab.kind === STRIP_TAB_KIND.INBOX_THREAD
        ? viewThread({ tab, unread: false })
        : openManagerThread({ agentId: tab.manager, root: tab.thread }),
    onAgent: (agentId) => tasks.agentView.onOpen(agentId),
    onPlace: openPlace,
  });

  const threadPane =
    paneTab === undefined ? null : (
      <ThreadPane
        tab={paneTab}
        head={
          phone ? (
            <InboxThreadHead
              tasks={tasks}
              agents={named}
              groups={shownGroups}
              workspaceId={workspaceId}
              tab={paneTab}
              back={{ label: INBOX_TITLE, onPress: closeThread }}
            />
          ) : undefined
        }
        alone={split.crowded}
        findable={tasks.shown && threadFocused}
        doneKey={
          <FeedThreadDoneKey
            tasks={tasks}
            agents={named}
            groups={shownGroups}
            workspaceId={workspaceId}
            tab={paneTab}
            keys={tasks.shown && threadFocused}
          />
        }
        detail={
          paneTab.kind === STRIP_TAB_KIND.THREAD ? (
            <ThreadSlackMark agentId={paneTab.manager} root={paneTab.thread} />
          ) : undefined
        }
        back={THREAD_PANE_BACK}
        expand={
          split.crowded
            ? undefined
            : {
                expanded: threadExpanded,
                onToggle: () => setExpandedPane(threadExpanded ? undefined : shownPane),
              }
        }
        onClose={closeThread}
      >
        <OptionKeysContext.Provider value={sideOptionKeys}>
          {paneTab.kind === STRIP_TAB_KIND.THREAD ? (
            <FeedManagerThreadTab
              key={paneTab.thread}
              tab={paneTab}
              tasks={tasks}
              agents={named}
              opened={openingOf(paneTab)}
            />
          ) : (
            <InboxThreadTab
              key={paneTab.inboxThread}
              itemId={paneTab.inboxThread}
              groups={shownGroups}
              whole={shownWhole}
              unread={openedUnread.current.get(paneTab.inboxThread) ?? false}
              tasks={tasks}
              agents={named}
              marks={marks}
            />
          )}
        </OptionKeysContext.Provider>
      </ThreadPane>
    );

  return (
    <LinkWorkspaceProvider value={tasks.workspace?.slug ?? workspaceId}>
      <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
        <FeedThreadsProvider readerId={tasks.me} agents={named} tasks={tasks} onOpenFile={openFile}>
          <OpenSkillFileProvider value={openSkillFile}>
            <AddressesOpenHere open={openHere}>
              <div
                ref={placeArea}
                className="desktop-task relative flex min-h-0 flex-1"
                data-panel-open={String(sidePanel.open)}
                data-page="inbox"
              >
                <PageFind
                  page={FIND_PAGE.INBOX}
                  active={tasks.shown && !sideFocused && !split.sideHeld}
                  hidden={sidePanel.fullScreen}
                >
                  <FacesAtRest>
                    <SideSplit
                      split={split}
                      side={threadPane}
                      main={
                        <>
                          <ThreadDoorsProvider value={threadDoors}>
                            <InboxViewPanes
                              view={view}
                              tasks={tasks}
                              agents={named}
                              groups={shownGroups}
                              whole={shownWhole}
                              marks={marks}
                              reading={reading}
                              failed={failed}
                              onRetry={onRetry}
                              shown={tasks.shown && !sidePanel.fullScreen && !split.alone}
                              keysAside={sideFocused || split.sideHeld}
                              head={head}
                              phoneHead={phoneHead}
                              onViewThread={viewThread}
                              onLeave={away?.onPress ?? (() => setView(INBOX_HEAD_VIEW.FEED))}
                              toFeed={viewChoice.toFeed}
                              mailThread={mailThread}
                              feed={{
                                workspaceId,
                                focus: chosen?.item.id,
                                onFeedKeys: feedKeys,
                                pagesOlder: tasks.listRead,
                              }}
                            />
                          </ThreadDoorsProvider>
                          {view === INBOX_HEAD_VIEW.LATER ? (
                            <Fill
                              as={FILL_ELEMENT.SECTION}
                              aria-label={INBOX_VIEW_WORDS[INBOX_HEAD_VIEW.LATER]}
                            >
                              {head}
                              {workspaceId === undefined ? null : (
                                <LaterList workspaceId={workspaceId} onOpen={openLater} />
                              )}
                            </Fill>
                          ) : null}
                        </>
                      }
                    />
                  </FacesAtRest>
                </PageFind>
                {drawing.panel === undefined ? null : (
                  <ChosenPageAsk
                    item={
                      paneTab?.kind === STRIP_TAB_KIND.INBOX_THREAD
                        ? paneTab.inboxThread
                        : undefined
                    }
                    thread={
                      paneTab?.kind === STRIP_TAB_KIND.THREAD
                        ? { managerId: paneTab.manager, root: paneTab.thread }
                        : undefined
                    }
                    readerId={tasks.me}
                  >
                    <SidePanel
                      {...drawing}
                      panel={drawing.panel}
                      host={{
                        kind: SIDE_PANEL_HOST.INBOX,
                        phone: phone
                          ? { back: INBOX_TITLE, onBack: sidePanel.onToggle }
                          : undefined,
                      }}
                      workspaceId={workspaceId}
                      agents={named}
                      views={views}
                      shown={tasks.shown}
                      focused={sideFocused}
                      onOpenTarget={openTarget}
                    />
                  </ChosenPageAsk>
                )}
              </div>
            </AddressesOpenHere>
          </OpenSkillFileProvider>
        </FeedThreadsProvider>
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
});

const INBOX_TITLE = INBOX_VIEW_WORDS.INBOX;

const THREAD_PANE_BACK = { label: INBOX_TITLE, place: INBOX_TITLE } as const;
