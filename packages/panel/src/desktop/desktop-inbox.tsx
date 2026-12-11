import { ENTITY_KIND } from "@repo/features/entity-kind";
import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import type { NewLineMark } from "@repo/features/new-line-model";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  type ChoiceItem,
  FILL_ELEMENT,
  Fill,
  SideSplit,
  TOOLBAR_CORNERS,
  Toolbar,
  useSideSplit,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import {
  type InboxThreadStripTab,
  STRIP_TAB_KIND,
  type ThreadStripTab,
  threadTab,
} from "@repo/ui/tab-strip-model";
import { Predicate } from "effect";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAppCommand } from "../app-commands.js";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { MemberDirectory } from "../member-directory.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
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
import { InboxPriority, InboxTriage } from "../tasks/inbox-priority.js";
import { InboxSplit } from "../tasks/inbox-split.js";
import { sameEntries, sameFields, sameSet, useKept } from "../tasks/kept-draws.js";
import { LaterList, laterOpener, useLaterOverdue } from "../tasks/later-list.js";
import type { ThreadOpening } from "../tasks/manager-chat-tab.js";
import {
  type OpenedThread,
  ThreadDoorsProvider,
  ThreadSlackMark,
} from "../tasks/manager-chat-threads.js";
import { COLUMN, pressTab, TAB_PRESS } from "../tasks/tab-press.js";
import { SIDE_PANEL_WIDTH } from "../tasks/task-tab-model.js";
import { useInboxListing } from "../tasks/use-inbox-listing.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import type { SidePanelTab } from "../tasks/use-side-panel.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { PhoneHead } from "./phone-head.js";
import { useColumnFocus } from "./side-panel.js";
import { THREAD_PANE_WORDS, ThreadPane } from "./thread-pane.js";

const THREAD_PANE_FEED_MIN = 400;

const THREAD_PANE_COLUMN = ".ui-side-split-pane";

type InboxPaneTab = ThreadStripTab | InboxThreadStripTab;

function heldThread(tab: SidePanelTab): boolean {
  return inboxPaneTab(tab) !== undefined;
}

function inboxPaneTab(tab: SidePanelTab | undefined): InboxPaneTab | undefined {
  if (tab === undefined || Predicate.isString(tab)) return undefined;

  return tab.kind === STRIP_TAB_KIND.THREAD || tab.kind === STRIP_TAB_KIND.INBOX_THREAD
    ? tab
    : undefined;
}

const INBOX_VIEW = {
  FEED: "feed",
  SPLIT: "split",
  FOCUS: "focus",
  PRIORITY: "priority",
  TRIAGE: "triage",
  LATER: "later",
} as const;

type InboxView = (typeof INBOX_VIEW)[keyof typeof INBOX_VIEW];

const INBOX_VIEW_WORDS = {
  LABEL: "Inbox views",
  [INBOX_VIEW.FEED]: "Inbox",
  [INBOX_VIEW.SPLIT]: "List",
  [INBOX_VIEW.FOCUS]: "Focus",
  [INBOX_VIEW.PRIORITY]: "Priority",
  [INBOX_VIEW.TRIAGE]: "Triage",
  [INBOX_VIEW.LATER]: LATER_LIST_WORDS.TITLE,
} as const;

function inboxViews(overdue: number): readonly ChoiceItem<InboxView>[] {
  return [
    { value: INBOX_VIEW.FEED, label: INBOX_VIEW_WORDS[INBOX_VIEW.FEED], icon: <GLYPH.INBOX /> },
    {
      value: INBOX_VIEW.SPLIT,
      label: INBOX_VIEW_WORDS[INBOX_VIEW.SPLIT],
      icon: <EntityGlyph kind={ENTITY_KIND.INBOX_ITEM} />,
    },
    {
      value: INBOX_VIEW.FOCUS,
      label: INBOX_VIEW_WORDS[INBOX_VIEW.FOCUS],
      icon: <GLYPH.CARD_STACK />,
    },
    {
      value: INBOX_VIEW.PRIORITY,
      label: INBOX_VIEW_WORDS[INBOX_VIEW.PRIORITY],
      icon: <GLYPH.GOAL />,
    },
    {
      value: INBOX_VIEW.TRIAGE,
      label: INBOX_VIEW_WORDS[INBOX_VIEW.TRIAGE],
      icon: <GLYPH.DECIDE />,
    },
    {
      value: INBOX_VIEW.LATER,
      label: INBOX_VIEW_WORDS[INBOX_VIEW.LATER],
      icon: <GLYPH.TIME />,
      ...(overdue === 0 ? undefined : { count: String(overdue) }),
    },
  ];
}

function InboxViews({
  view,
  onView,
}: {
  view: InboxView;
  onView: (view: InboxView) => void;
}): React.JSX.Element {
  const overdue = useLaterOverdue();

  return (
    <ChoiceBar
      label={INBOX_VIEW_WORDS.LABEL}
      items={inboxViews(overdue)}
      value={view}
      look={CHOICE_BAR_LOOK.SEGMENTED}
      size={CHOICE_BAR_SIZE.COMPACT}
      onChange={onView}
    />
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

  const { onArea, focus, setFocus } = useColumnFocus(
    tasks.tabKeys,
    tasks.takeTabKeys,
    THREAD_PANE_COLUMN,
  );

  const paneTab = sidePanel.open ? inboxPaneTab(sidePanel.tab) : undefined;

  const measured = useSideSplit({
    open: paneTab !== undefined,
    width: sidePanel.width,
    bounds: SIDE_PANEL_WIDTH,
    mainMin: THREAD_PANE_FEED_MIN,
    label: THREAD_PANE_WORDS.RESIZE,
    onResize: sidePanel.onResize,
  });

  const split = phone && measured.open ? { ...measured, alone: true, sideHeld: true } : measured;
  const sideFocused = split.open && (split.alone || focus === COLUMN.SIDE);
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

  const sideOptionKeys = sideFocused ? optionKeys : undefined;
  const feedKeys = useCallback(() => setFocus(COLUMN.MAIN), [setFocus]);
  const openedUnread = useRef(new Map<string, boolean>());
  const openedMarks = useRef(new Map<string, Map<string, NewLineMark>>());

  const pressing = useRef({ sidePanel, mainTabs: tasks.mainTabs, onKeys: setFocus });
  const [view, setView] = useState<InboxView>(INBOX_VIEW.FEED);
  const chosenId = chosen?.item.id;
  const [viewChose, setViewChose] = useState(chosenId);
  const openPlace = useOpenPlace();

  if (chosenId !== viewChose) {
    setViewChose(chosenId);

    if (chosenId !== undefined) setView(INBOX_VIEW.FEED);
  }

  useLayoutEffect(() => {
    pressing.current = { sidePanel, mainTabs: tasks.mainTabs, onKeys: setFocus };
  });

  const openOnly = useCallback((tab: InboxPaneTab) => {
    const { sidePanel: panel } = pressing.current;

    for (const each of panel.strip.filter(heldThread)) panel.onClose(each);
    pressTab(pressing.current, { kind: TAB_PRESS.PANEL, tab });
  }, []);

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
    const { sidePanel: panel } = pressing.current;

    for (const each of panel.strip.filter(heldThread)) panel.onClose(each);
    panel.onSetOpen(false);
    setFocus(COLUMN.MAIN);
  }, [setFocus]);

  const toggleAsked = sidePanel.toggleAsked;
  const answerToggle = sidePanel.onToggleAskedAnswered;
  useLayoutEffect(() => {
    if (toggleAsked) answerToggle();
  }, [toggleAsked, answerToggle]);

  useAppCommand(APP_COMMAND.CLOSE_THREAD, split.open && tasks.shown ? closeThread : undefined);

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

  const viewChoice = <InboxViews view={view} onView={setView} />;
  const title = INBOX_VIEW_WORDS[view];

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
        alone={split.alone}
        findable={tasks.shown && sideFocused}
        standing={
          <FeedThreadStanding
            tasks={tasks}
            agents={named}
            groups={shownGroups}
            workspaceId={tasks.workspace?.id}
            tab={paneTab}
            keys={tasks.shown && sideFocused}
          />
        }
        detail={
          paneTab.kind === STRIP_TAB_KIND.THREAD ? (
            <ThreadSlackMark agentId={paneTab.manager} root={paneTab.thread} />
          ) : undefined
        }
        back={THREAD_PANE_BACK}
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
    <LinkWorkspaceProvider value={tasks.workspace?.slug ?? tasks.workspace?.id}>
      <MemberDirectory workspace={tasks.workspace} readerId={tasks.me}>
        <FeedThreadsProvider readerId={tasks.me} agents={named} tasks={tasks}>
          <div
            ref={placeArea}
            className="desktop-task relative flex min-h-0 flex-1"
            data-panel-open="false"
            data-page="inbox"
          >
            <PageFind page={FIND_PAGE.INBOX} active={tasks.shown && !sideFocused}>
              <SideSplit
                split={split}
                side={threadPane}
                main={
                  <>
                    <Fill
                      as={FILL_ELEMENT.SECTION}
                      className="[&[hidden]]:hidden"
                      aria-label={INBOX_TITLE}
                      hidden={view !== INBOX_VIEW.FEED}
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
                          shown={tasks.shown}
                          workspaceId={tasks.workspace?.id}
                          focus={chosen?.item.id}
                          head={head}
                          onViewThread={viewThread}
                          keysAside={sideFocused}
                          onFeedKeys={feedKeys}
                          findable={view === INBOX_VIEW.FEED}
                          pagesOlder={view === INBOX_VIEW.FEED && tasks.listRead}
                        />
                      </ThreadDoorsProvider>
                    </Fill>
                    {view === INBOX_VIEW.SPLIT ? (
                      <Fill
                        as={FILL_ELEMENT.SECTION}
                        aria-label={INBOX_VIEW_WORDS[INBOX_VIEW.SPLIT]}
                      >
                        <ThreadDoorsProvider value={threadDoors}>
                          <InboxSplit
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
                            head={head}
                            onViewThread={viewThread}
                          />
                        </ThreadDoorsProvider>
                      </Fill>
                    ) : null}
                    {view === INBOX_VIEW.FOCUS ? (
                      <Fill
                        as={FILL_ELEMENT.SECTION}
                        aria-label={INBOX_VIEW_WORDS[INBOX_VIEW.FOCUS]}
                      >
                        <InboxFocus
                          groups={shownGroups}
                          whole={shownWhole}
                          tasks={tasks}
                          agents={named}
                          marks={marks}
                          reading={reading}
                          failed={failed}
                          onRetry={onRetry}
                          shown={tasks.shown && !sideFocused}
                          head={head}
                          onLeave={() => setView(INBOX_VIEW.FEED)}
                        />
                      </Fill>
                    ) : null}
                    {view === INBOX_VIEW.PRIORITY ? (
                      <Fill
                        as={FILL_ELEMENT.SECTION}
                        aria-label={INBOX_VIEW_WORDS[INBOX_VIEW.PRIORITY]}
                      >
                        <InboxPriority head={head} shown={tasks.shown} />
                      </Fill>
                    ) : null}
                    {view === INBOX_VIEW.TRIAGE ? (
                      <Fill
                        as={FILL_ELEMENT.SECTION}
                        aria-label={INBOX_VIEW_WORDS[INBOX_VIEW.TRIAGE]}
                      >
                        <InboxTriage head={head} shown={tasks.shown && !sideFocused} />
                      </Fill>
                    ) : null}
                    {view === INBOX_VIEW.LATER ? (
                      <Fill
                        as={FILL_ELEMENT.SECTION}
                        aria-label={INBOX_VIEW_WORDS[INBOX_VIEW.LATER]}
                      >
                        {head}
                        <LaterList onOpen={openLater} />
                      </Fill>
                    ) : null}
                  </>
                }
              />
            </PageFind>
          </div>
        </FeedThreadsProvider>
      </MemberDirectory>
    </LinkWorkspaceProvider>
  );
});

const INBOX_TITLE = "Inbox";

const THREAD_PANE_BACK = { label: INBOX_TITLE, place: INBOX_TITLE } as const;
