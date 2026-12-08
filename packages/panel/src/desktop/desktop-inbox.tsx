import { messageFailureWords } from "@repo/features/agent-refusal-words";
import { AGENT_CALL_FAILURE, type AgentInboxMessagedView } from "@repo/features/agent-view";
import type { InboxAnyHolder, InboxHolderAgent } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import type { NewLineMark } from "@repo/features/new-line-model";
import { TOOL_TARGET, type ToolTarget } from "@repo/features/tool-call-model";
import { FILL_ELEMENT, Fill, TOOLBAR_CORNERS, TOOLBAR_INSET, Toolbar } from "@repo/ui";
import {
  STRIP_TAB_KIND,
  type StripTab,
  type ThreadStripTab,
  threadTab,
} from "@repo/ui/tab-strip-model";
import { Predicate } from "effect";
import { memo, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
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
import type { InboxNewThread, InboxPaneDoors } from "../tasks/inbox-pane.js";
import { sameEntries, sameFields, sameSet, useKept } from "../tasks/kept-draws.js";
import type { ThreadOpening } from "../tasks/manager-chat-tab.js";
import { type OpenedThread, ThreadDoorsProvider } from "../tasks/manager-chat-threads.js";
import { COLUMN, pressTab, TAB_PRESS } from "../tasks/tab-press.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { useInboxListing } from "../tasks/use-inbox-listing.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { PhoneHead } from "./phone-head.js";
import { SIDE_PANEL_HOLDER, SidePanel, useColumnFocus, useSidePanelDrawing } from "./side-panel.js";
import { useTabViews } from "./strip-tabs.js";
import { taskCardOf } from "./task-card.js";

const NO_UNREAD: readonly StripTab[] = [];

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

  const head = phone ? (
    <PhoneHead
      place="inbox"
      start={phoneStart}
      title={INBOX_TITLE}
      titleReplayUnmasked
      end={null}
      corners={TOOLBAR_CORNERS.FIT}
    />
  ) : (
    <Toolbar title={INBOX_TITLE} titleReplayUnmasked end={TOOLBAR_INSET.COLUMN} />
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
                  />
                </ThreadDoorsProvider>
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
});

const INBOX_TITLE = "Inbox";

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
              failed: answer,
            };
          }

          onStarted(item, answer.item.id);

          return undefined;
        }),
  };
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
