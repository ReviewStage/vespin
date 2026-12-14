import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import type { NumberedAddress } from "@repo/features/link-grammar";
import type { MentionLines } from "@repo/features/mention-link";
import type { NewLineMark } from "@repo/features/new-line-model";
import type { PagePlace } from "@repo/features/page-wire";
import { TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import { INBOX_VIEW, type InboxView } from "@repo/settings/inbox-view";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  BUTTON_SIZE,
  BUTTON_VARIANT,
  Button,
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChevronDownIcon,
  ChoiceBar,
  FILL_ELEMENT,
  Fill,
  MailIcon,
  Menu,
  SideSplit,
  TOOLBAR_CORNERS,
  Toolbar,
  useMenu,
  useSideSplit,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import {
  type InboxThreadStripTab,
  pageTab,
  STRIP_TAB_KIND,
  type StripTab,
  type ThreadStripTab,
  threadTab,
} from "@repo/ui/tab-strip-model";
import { Predicate, Schema } from "effect";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { useInboxMailThread } from "../inbox-route.js";
import { MemberDirectory } from "../member-directory.js";
import { HERE } from "../places/pressed-address.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { useSteadyDoor } from "../steady-door.js";
import { OptionKeysContext, useOptionKeysIn } from "../tasks/inbox-ask-controls.js";
import {
  FeedManagerThreadTab,
  FeedThreadStanding,
  FeedThreadsProvider,
  InboxFeed,
  InboxThreadTab,
  type ViewedThread,
} from "../tasks/inbox-feed.js";
import { InboxFocus } from "../tasks/inbox-focus.js";
import { InboxMail } from "../tasks/inbox-mail.js";
import { InboxPriority } from "../tasks/inbox-priority.js";
import { sameEntries, sameFields, sameSet, useKept } from "../tasks/kept-draws.js";
import { LaterList, laterOpener, useLaterOverdue } from "../tasks/later-list.js";
import type { ThreadOpening } from "../tasks/manager-chat-tab.js";
import {
  type OpenedThread,
  ThreadDoorsProvider,
  ThreadSlackMark,
} from "../tasks/manager-chat-threads.js";
import type { OpenFileLines } from "../tasks/mention-chip.js";
import { ChosenPageAsk } from "../tasks/page-ask-dock.js";
import { COLUMN, pressTab, TAB_PRESS, type TabPressed } from "../tasks/tab-press.js";
import { PULL_REQUEST_VIEW, THREAD_PANE_WIDTH } from "../tasks/task-tab-model.js";
import { useInboxListing } from "../tasks/use-inbox-listing.js";
import { OpenAddressesHere, openPullRequestsHere, useOpenPlace } from "../tasks/use-open-link.js";
import type { FileReads, SidePanelTab } from "../tasks/use-side-panel.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { selectShownInboxViews, useAppStateSlice } from "../use-app-state.js";
import { keptKey, useKept as useKeptChoice } from "../use-kept.js";
import { PhoneHead } from "./phone-head.js";
import {
  SIDE_PANEL_HOLDER,
  SidePanel,
  showPullRequest,
  useColumnFocus,
  useSidePanelDrawing,
} from "./side-panel.js";
import { useTabViews } from "./strip-tabs.js";
import { THREAD_PANE_WORDS, ThreadPane } from "./thread-pane.js";

const THREAD_PANE_FEED_MIN = 400;

const EVERYONE_VIEWS: readonly InboxView[] = [INBOX_VIEW.FOCUS, INBOX_VIEW.FEED];

const SEGMENTS_MOST = EVERYONE_VIEWS.length;

const KEPT_VIEW = keptKey(
  "app.inboxView",
  Schema.fromJsonString(Schema.Literals(Object.values(INBOX_VIEW))),
);

const NO_UNREAD: readonly StripTab[] = [];

const NO_OPEN_AGENTS: readonly string[] = [];

type InboxPaneTab = ThreadStripTab | InboxThreadStripTab;

function paneKey(tab: InboxPaneTab): string {
  return tab.kind === STRIP_TAB_KIND.THREAD ? tab.thread : tab.inboxThread;
}

const INBOX_HEAD_VIEW = {
  ...INBOX_VIEW,
  LATER: "later",
} as const;

type InboxHeadView = (typeof INBOX_HEAD_VIEW)[keyof typeof INBOX_HEAD_VIEW];

const INBOX_VIEW_WORDS = {
  LABEL: "Inbox views",
  INBOX: "Inbox",
  [INBOX_HEAD_VIEW.FEED]: "Feed",
  [INBOX_HEAD_VIEW.PRIORITY]: "Priority",
  [INBOX_HEAD_VIEW.FOCUS]: "Focus",
  [INBOX_HEAD_VIEW.MAIL]: "Mail",
  [INBOX_HEAD_VIEW.LATER]: LATER_LIST_WORDS.TITLE,
} as const satisfies Record<InboxHeadView, string> & {
  readonly LABEL: string;
  readonly INBOX: string;
};

const INBOX_VIEW_GLYPH = {
  [INBOX_HEAD_VIEW.FEED]: <GLYPH.INBOX />,
  [INBOX_HEAD_VIEW.PRIORITY]: <GLYPH.GOAL />,
  [INBOX_HEAD_VIEW.FOCUS]: <GLYPH.CARD_STACK />,
  [INBOX_HEAD_VIEW.MAIL]: <MailIcon />,
} as const satisfies Record<InboxView, React.ReactNode>;

function ViewMenu({
  shown,
  view,
  open,
  onView,
}: {
  shown: readonly InboxView[];
  view: InboxView;
  open: boolean;
  onView: (view: InboxView) => void;
}): React.JSX.Element {
  const menu = useMenu(open);

  return (
    <>
      <Button
        variant={BUTTON_VARIANT.OUTLINE}
        size={BUTTON_SIZE.COMPACT}
        icon={INBOX_VIEW_GLYPH[view]}
        trailing={<ChevronDownIcon />}
        {...menu.trigger()}
      >
        {INBOX_VIEW_WORDS[view]}
      </Button>
      {menu.drawn === undefined ? null : (
        <Menu
          label={INBOX_VIEW_WORDS.LABEL}
          menu={menu.drawn}
          replayUnmasked
          groups={[
            shown.map((each) => ({
              label: INBOX_VIEW_WORDS[each],
              icon: INBOX_VIEW_GLYPH[each],
              checked: each === view,
              onSelect: () => onView(each),
            })),
          ]}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function LaterButton({ on, onPress }: { on: boolean; onPress: () => void }): React.JSX.Element {
  const overdue = useLaterOverdue();

  return (
    <Button
      variant={on ? BUTTON_VARIANT.SUBTLE : BUTTON_VARIANT.QUIET}
      size={BUTTON_SIZE.COMPACT}
      pressed={on}
      icon={<GLYPH.TIME />}
      trailing={overdue === 0 ? undefined : String(overdue)}
      onClick={onPress}
    >
      {INBOX_VIEW_WORDS[INBOX_HEAD_VIEW.LATER]}
    </Button>
  );
}

function InboxViews({
  shown,
  view,
  last,
  open,
  onView,
  onLater,
}: {
  shown: readonly InboxView[];
  view: InboxHeadView;
  last: InboxView;
  open: boolean;
  onView: (view: InboxView) => void;
  onLater: (view: InboxHeadView) => void;
}): React.JSX.Element {
  const later = view === INBOX_HEAD_VIEW.LATER;
  const current = later ? last : view;

  return (
    <>
      {shown.length > SEGMENTS_MOST ? (
        <ViewMenu shown={shown} view={current} open={open} onView={onView} />
      ) : (
        <ChoiceBar<InboxView>
          label={INBOX_VIEW_WORDS.LABEL}
          items={shown.map((each) => ({
            value: each,
            label: INBOX_VIEW_WORDS[each],
            icon: INBOX_VIEW_GLYPH[each],
          }))}
          value={later ? undefined : current}
          look={CHOICE_BAR_LOOK.SEGMENTED}
          size={CHOICE_BAR_SIZE.COMPACT}
          onChange={onView}
        />
      )}
      <LaterButton on={later} onPress={() => onLater(later ? last : INBOX_HEAD_VIEW.LATER)} />
    </>
  );
}

interface DesktopInboxProps {
  tasks: TasksControl;
  room?: ShellRoom;
  phoneStart?: React.ReactNode;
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
  phoneStart = null,
}: DesktopInboxProps): React.JSX.Element {
  const drawn = useKept(tasks, sameTasks);

  return <DrawnInbox tasks={drawn} room={room} phoneStart={phoneStart} />;
});

const DrawnInbox = memo(function DrawnInbox({
  tasks,
  room,
  phoneStart,
}: Required<DesktopInboxProps>): React.JSX.Element {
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

  const shownViews = useAppStateSlice(selectShownInboxViews) ?? EVERYONE_VIEWS;
  const chosenId = chosen?.item.id;
  const mailThread = useInboxMailThread().thread;
  const mailOn = mailThread === undefined ? undefined : INBOX_HEAD_VIEW.MAIL;
  const opensOn = chosenId === undefined ? mailOn : INBOX_HEAD_VIEW.FEED;
  const [picked, setView] = useState<InboxHeadView | undefined>(opensOn);
  const [viewChose, setViewChose] = useState(chosenId);
  const [mailChose, setMailChose] = useState(mailThread);
  const [keptView, keepView] = useKeptChoice(KEPT_VIEW, INBOX_VIEW.FOCUS);
  const openPlace = useOpenPlace();

  if (chosenId !== viewChose) {
    setViewChose(chosenId);

    if (chosenId !== undefined) setView(INBOX_HEAD_VIEW.FEED);
  }

  if (mailThread !== mailChose) {
    setMailChose(mailThread);

    if (mailOn !== undefined) setView(mailOn);
  }

  const restingView = shownViews.includes(keptView) ? keptView : INBOX_VIEW.FOCUS;

  const view =
    picked === INBOX_HEAD_VIEW.LATER || (picked !== undefined && shownViews.includes(picked))
      ? picked
      : restingView;

  const [lastView, setLastView] = useState<InboxView>(restingView);

  if (view !== INBOX_HEAD_VIEW.LATER && view !== lastView) setLastView(view);

  const chooseView = useCallback(
    (next: InboxView) => {
      setView(next);
      keepView(next);
    },
    [keepView],
  );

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

  const viewChoice = (
    <InboxViews
      shown={shownViews}
      view={view}
      last={lastView}
      open={tasks.shown}
      onView={chooseView}
      onLater={setView}
    />
  );

  const title =
    view === INBOX_HEAD_VIEW.LATER
      ? INBOX_VIEW_WORDS[INBOX_HEAD_VIEW.LATER]
      : INBOX_VIEW_WORDS.INBOX;

  const head = phone ? (
    <PhoneHead
      place="inbox"
      start={phoneStart}
      title={title}
      titleReplayUnmasked
      end={viewChoice}
      corners={TOOLBAR_CORNERS.FIT}
    />
  ) : (
    <Toolbar title={title} titleReplayUnmasked actions={viewChoice} />
  );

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
        alone={split.crowded}
        findable={tasks.shown && threadFocused}
        standing={
          <FeedThreadStanding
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
          <OpenAddressesHere value={openHere}>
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
                <SideSplit
                  split={split}
                  side={threadPane}
                  main={
                    <>
                      <Fill
                        as={FILL_ELEMENT.SECTION}
                        className="[&[hidden]]:hidden"
                        aria-label={INBOX_TITLE}
                        hidden={view !== INBOX_HEAD_VIEW.FEED}
                      >
                        <ThreadDoorsProvider value={threadDoors}>
                          <InboxFeed
                            tasks={tasks}
                            agents={named}
                            groups={shownGroups}
                            whole={shownWhole}
                            marks={marks}
                            reading={reading}
                            failed={failed}
                            onRetry={onRetry}
                            shown={tasks.shown && !sidePanel.fullScreen && !split.alone}
                            workspaceId={workspaceId}
                            focus={chosen?.item.id}
                            head={head}
                            onViewThread={viewThread}
                            keysAside={sideFocused || split.sideHeld}
                            onFeedKeys={feedKeys}
                            findable={view === INBOX_HEAD_VIEW.FEED}
                            pagesOlder={view === INBOX_HEAD_VIEW.FEED && tasks.listRead}
                          />
                        </ThreadDoorsProvider>
                      </Fill>
                      {view === INBOX_HEAD_VIEW.PRIORITY ? (
                        <Fill
                          as={FILL_ELEMENT.SECTION}
                          aria-label={INBOX_VIEW_WORDS[INBOX_HEAD_VIEW.PRIORITY]}
                        >
                          <ThreadDoorsProvider value={threadDoors}>
                            <InboxPriority
                              tasks={tasks}
                              agents={named}
                              groups={shownGroups}
                              whole={shownWhole}
                              marks={marks}
                              reading={reading}
                              failed={failed}
                              onRetry={onRetry}
                              shown={tasks.shown}
                              head={head}
                              onViewThread={viewThread}
                            />
                          </ThreadDoorsProvider>
                        </Fill>
                      ) : null}
                      {view === INBOX_HEAD_VIEW.FOCUS ? (
                        <Fill
                          as={FILL_ELEMENT.SECTION}
                          aria-label={INBOX_VIEW_WORDS[INBOX_HEAD_VIEW.FOCUS]}
                        >
                          <ThreadDoorsProvider value={threadDoors}>
                            <InboxFocus
                              groups={shownGroups}
                              whole={shownWhole}
                              tasks={tasks}
                              agents={named}
                              marks={marks}
                              reading={reading}
                              failed={failed}
                              onRetry={onRetry}
                              shown={
                                tasks.shown &&
                                !sidePanel.fullScreen &&
                                !split.alone &&
                                !sideFocused &&
                                !split.sideHeld
                              }
                              head={head}
                              onViewThread={viewThread}
                              onLeave={() => setView(INBOX_HEAD_VIEW.FEED)}
                            />
                          </ThreadDoorsProvider>
                        </Fill>
                      ) : null}
                      {view === INBOX_HEAD_VIEW.MAIL ? (
                        <Fill
                          as={FILL_ELEMENT.SECTION}
                          aria-label={INBOX_VIEW_WORDS[INBOX_HEAD_VIEW.MAIL]}
                        >
                          <ThreadDoorsProvider value={threadDoors}>
                            <InboxMail
                              groups={shownGroups}
                              whole={shownWhole}
                              tasks={tasks}
                              agents={named}
                              marks={marks}
                              reading={reading}
                              failed={failed}
                              onRetry={onRetry}
                              shown={
                                tasks.shown &&
                                !sidePanel.fullScreen &&
                                !split.alone &&
                                !sideFocused &&
                                !split.sideHeld
                              }
                              head={head}
                              onViewThread={viewThread}
                              onLeave={() => setView(INBOX_HEAD_VIEW.FEED)}
                            />
                          </ThreadDoorsProvider>
                        </Fill>
                      ) : null}
                      {view === INBOX_HEAD_VIEW.LATER ? (
                        <Fill
                          as={FILL_ELEMENT.SECTION}
                          aria-label={INBOX_VIEW_WORDS[INBOX_HEAD_VIEW.LATER]}
                        >
                          {head}
                          <LaterList onOpen={openLater} />
                        </Fill>
                      ) : null}
                    </>
                  }
                />
              </PageFind>
              {drawing.panel === undefined ? null : (
                <ChosenPageAsk
                  item={
                    paneTab?.kind === STRIP_TAB_KIND.INBOX_THREAD ? paneTab.inboxThread : undefined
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
                    unread={NO_UNREAD}
                    holder={SIDE_PANEL_HOLDER.INBOX}
                    taskId=""
                    workspaceId={workspaceId}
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
                  />
                </ChosenPageAsk>
              )}
            </div>
          </OpenAddressesHere>
        </FeedThreadsProvider>
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
});

const INBOX_TITLE = INBOX_VIEW_WORDS.INBOX;

const THREAD_PANE_BACK = { label: INBOX_TITLE, place: INBOX_TITLE } as const;
