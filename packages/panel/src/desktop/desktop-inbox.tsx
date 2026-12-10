import { ENTITY_KIND } from "@repo/features/entity-kind";
import { LATER_LIST_WORDS } from "@repo/features/later-list-words";
import type { NewLineMark } from "@repo/features/new-line-model";
import { TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import {
  CHOICE_BAR_LOOK,
  CHOICE_BAR_SIZE,
  ChoiceBar,
  type ChoiceItem,
  FILL_ELEMENT,
  Fill,
  TOOLBAR_CORNERS,
  TOOLBAR_INSET,
  Toolbar,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import {
  STRIP_TAB_KIND,
  type StripTab,
  type ThreadStripTab,
  threadTab,
} from "@repo/ui/tab-strip-model";
import { Predicate } from "effect";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { FIND_PAGE, PageFind } from "../find-in-tab.js";
import { MemberDirectory } from "../member-directory.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { OptionKeysContext, useOptionKeysIn } from "../tasks/inbox-ask-controls.js";
import {
  FeedManagerThreadTab,
  FeedThreadsProvider,
  InboxFeed,
  InboxThreadTab,
  type ViewedThread,
} from "../tasks/inbox-feed.js";
import { InboxSplit } from "../tasks/inbox-split.js";
import { sameEntries, sameFields, sameSet, useKept } from "../tasks/kept-draws.js";
import { LaterList, laterOpener, useLaterOverdue } from "../tasks/later-list.js";
import type { ThreadOpening } from "../tasks/manager-chat-tab.js";
import { type OpenedThread, ThreadDoorsProvider } from "../tasks/manager-chat-threads.js";
import { COLUMN, pressTab, TAB_PRESS } from "../tasks/tab-press.js";
import { useInboxListing } from "../tasks/use-inbox-listing.js";
import { useOpenPlace } from "../tasks/use-open-link.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { PhoneHead } from "./phone-head.js";
import { SIDE_PANEL_HOLDER, SidePanel, useColumnFocus, useSidePanelDrawing } from "./side-panel.js";
import { useTabViews } from "./strip-tabs.js";

const NO_UNREAD: readonly StripTab[] = [];

const INBOX_VIEW = {
  FEED: "feed",
  SPLIT: "split",
  LATER: "later",
} as const;

type InboxView = (typeof INBOX_VIEW)[keyof typeof INBOX_VIEW];

const INBOX_VIEW_WORDS = {
  LABEL: "Inbox views",
  [INBOX_VIEW.FEED]: "Inbox",
  [INBOX_VIEW.SPLIT]: "List",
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

const NO_OPEN_AGENTS: readonly string[] = [];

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
  const { onArea, focus, setFocus } = useColumnFocus(tasks.tabKeys, tasks.takeTabKeys);
  const drawing = useSidePanelDrawing(sidePanel);
  const views = useTabViews();
  const sideFocused = sidePanel.open && (focus === COLUMN.SIDE || sidePanel.fullScreen);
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

  const viewThread = useCallback(({ tab, unread }: ViewedThread) => {
    openedUnread.current.set(tab.inboxThread, unread);
    pressTab(pressing.current, { kind: TAB_PRESS.PANEL, tab });
  }, []);

  const openManagerThread = useCallback(({ agentId, root, mark }: OpenedThread) => {
    if (mark !== undefined) {
      const byRoot = openedMarks.current.get(agentId) ?? new Map<string, NewLineMark>();
      byRoot.set(root, mark);
      openedMarks.current.set(agentId, byRoot);
    }

    pressTab(pressing.current, { kind: TAB_PRESS.PANEL, tab: threadTab(root, agentId) });
  }, []);

  const shownThread =
    sidePanel.open &&
    sidePanel.tab !== undefined &&
    !Predicate.isString(sidePanel.tab) &&
    sidePanel.tab.kind === STRIP_TAB_KIND.THREAD
      ? sidePanel.tab.thread
      : undefined;

  const threadDoors = useMemo(
    () => ({ open: shownThread, onOpen: openManagerThread }),
    [shownThread, openManagerThread],
  );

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
    <Toolbar title={title} titleReplayUnmasked actions={viewChoice} end={TOOLBAR_INSET.COLUMN} />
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
                  />
                </ThreadDoorsProvider>
              </Fill>
              {view === INBOX_VIEW.SPLIT ? (
                <Fill as={FILL_ELEMENT.SECTION} aria-label={INBOX_VIEW_WORDS[INBOX_VIEW.SPLIT]}>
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
              {view === INBOX_VIEW.LATER ? (
                <Fill as={FILL_ELEMENT.SECTION} aria-label={INBOX_VIEW_WORDS[INBOX_VIEW.LATER]}>
                  {head}
                  <LaterList onOpen={openLater} />
                </Fill>
              ) : null}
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
});

const INBOX_TITLE = "Inbox";
