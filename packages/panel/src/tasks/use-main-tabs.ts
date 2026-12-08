import {
  type AgentStripTab,
  agentTab,
  type DraftStripTab,
  draftTab,
  inTaskOrder,
  movedOrder,
  replacementOf,
  STRIP_TAB_KIND,
  type StripTab,
  sameTab,
  stampedViewed,
  storedStripTab,
  type ViewedAt,
  viewedLast,
  withoutViewedAt,
} from "@repo/ui/tab-strip-model";
import { absurd, Option, Schema } from "effect";
import { useCallback, useEffect, useMemo, useState } from "react";
// oxlint-disable-next-line import/no-cycle -- held in tools/oxlint/vespin/cycle-baseline.json
import { stripTabKept, stripTabStays } from "./strip-tab-kinds.js";
import { MAIN_TAB } from "./task-tab-model.js";

type OverviewTab = typeof MAIN_TAB.OVERVIEW;

export function isOverviewTab(tab: StripTab | undefined): tab is OverviewTab {
  return tab === MAIN_TAB.OVERVIEW;
}

export type MainTab = OverviewTab | AgentStripTab | DraftStripTab;

const STORAGE_KEY = "app.mainTabs";

const CLOSED_AGENTS_KEPT = 500;

const OPEN_ARCHIVED_KEPT = 50;

const RECENT_KEPT = 20;

const TASKS_KEPT = 500;

const VIEWED_KEPT = 50;

const keptTabSchema = Schema.Union([
  storedStripTab(STRIP_TAB_KIND.AGENT, { agent: Schema.String }),
  Schema.Literal(MAIN_TAB.OVERVIEW),
]);

const keptViewedSchema = Schema.Struct({ tab: keptTabSchema, at: Schema.Number });

const taskChoicesSchema = Schema.Struct({
  recent: Schema.optional(Schema.Array(keptTabSchema)),
  order: Schema.optional(Schema.Array(keptTabSchema)),
  viewedAt: Schema.optional(Schema.Array(keptViewedSchema)),
});

const mainTabsSchema = Schema.Struct({
  closedAgents: Schema.Array(Schema.String),
  dozing: Schema.optional(Schema.Array(Schema.String)),
  openArchived: Schema.optional(Schema.Array(Schema.String)),
  tasks: Schema.Record(Schema.String, taskChoicesSchema),
});

type MainTabsState = typeof mainTabsSchema.Type;

interface TaskChoices {
  readonly recent?: readonly MainTab[] | undefined;
  readonly order?: readonly MainTab[] | undefined;
  readonly viewedAt?: readonly ViewedAt<MainTab>[] | undefined;
}

interface HeldState {
  readonly closedAgents: readonly string[];
  readonly dozing: readonly string[];
  readonly openArchived: readonly string[];
  readonly tasks: Readonly<Record<string, TaskChoices>>;
}

const storedMainTabs = Schema.fromJsonString(mainTabsSchema);
const decodeKept = Schema.decodeUnknownOption(storedMainTabs);
const encodeStored = Schema.encodeSync(storedMainTabs);

const NOTHING_KEPT: HeldState = { closedAgents: [], dozing: [], openArchived: [], tasks: {} };

const NO_CHOICES: TaskChoices = {};

const NO_TABS: readonly MainTab[] = [];

const NO_STAMPS: readonly ViewedAt<MainTab>[] = [];

export interface MainTabsControl {
  tabs: readonly MainTab[];
  tab: MainTab | undefined;
  returnTab: MainTab | undefined;
  openAgents: readonly string[] | undefined;
  newTabAsked: boolean;
  onChoose: (tab: MainTab) => void;
  onShow: (taskId: string, tab: MainTab, live?: boolean) => void;
  onClose: (tab: MainTab) => void;
  onMove: (tab: MainTab, to: number) => void;
  onNewTab: () => void;
  onNewTabAnswered: () => void;
  viewedAt: readonly ViewedAt<MainTab>[];
  onViewedAt: (
    taskId: string,
    viewed: readonly MainTab[],
    standing: readonly MainTab[],
    at: number,
  ) => void;
  onDoze: (tab: AgentStripTab) => void;
}

interface DrawnTabs {
  taskId: string | undefined;
  agents: readonly string[] | undefined;
  archived: readonly string[] | undefined;
  draft: string | undefined;
}

function choicesOn(held: HeldState, taskId: string | undefined): TaskChoices {
  return taskId === undefined ? NO_CHOICES : (held.tasks[taskId] ?? NO_CHOICES);
}

function withChoices(
  held: HeldState,
  taskId: string | undefined,
  change: (was: TaskChoices) => TaskChoices,
): HeldState {
  if (taskId === undefined) return held;
  const was = choicesOn(held, taskId);
  const choice = change(was);

  if (choice === was) return held;
  const kept = Object.entries(held.tasks).filter(([task]) => task !== taskId);

  return {
    ...held,
    tasks: Object.fromEntries([...kept, [taskId, choice] as const].slice(-TASKS_KEPT)),
  };
}

function openAgentsOf(
  held: HeldState,
  agents: readonly string[] | undefined,
  archived: readonly string[] | undefined,
) {
  if (agents === undefined) return undefined;
  const live = agents.filter((agent) => !held.closedAgents.includes(agent));
  const opened = (archived ?? []).filter((agent) => held.openArchived.includes(agent));

  return opened.length === 0 ? live : [...live, ...opened];
}

function movableOf(held: HeldState, drawn: DrawnTabs): readonly MainTab[] {
  const choices = choicesOn(held, drawn.taskId);

  const agents = (openAgentsOf(held, drawn.agents, drawn.archived) ?? []).map((agent) =>
    agentTab(agent),
  );

  const draft = drawn.draft === undefined ? [] : [draftTab(drawn.draft)];
  const order = choices.order ?? NO_TABS;

  return inTaskOrder([...agents, ...draft], order, (tab) => tab);
}

function stripOf(held: HeldState, drawn: DrawnTabs): readonly MainTab[] {
  return [MAIN_TAB.OVERVIEW, ...movableOf(held, drawn)];
}

function stands(held: HeldState, drawn: DrawnTabs, tab: MainTab): boolean {
  return stripOf(held, drawn).some((each) => sameTab(each, tab));
}

function shownIn(held: HeldState, drawn: DrawnTabs): MainTab | undefined {
  if (drawn.taskId === undefined) return undefined;

  if (drawn.agents === undefined) return shownBeforeList(held, drawn);
  const recent = choicesOn(held, drawn.taskId).recent ?? NO_TABS;

  const last = recent.at(-1);

  if (last !== undefined && leftDraft(last) && !stands(held, drawn, last)) {
    return movableOf(held, drawn).at(-1);
  }

  return recent.findLast((tab) => stands(held, drawn, tab)) ?? MAIN_TAB.OVERVIEW;
}

function leftDraft(tab: MainTab): boolean {
  return !isOverviewTab(tab) && tab.kind === STRIP_TAB_KIND.DRAFT;
}

function returnedTo(held: HeldState, drawn: DrawnTabs): MainTab | undefined {
  const recent = choicesOn(held, drawn.taskId).recent ?? NO_TABS;

  return (
    recent.findLast((tab) => !isOverviewTab(tab) && stands(held, drawn, tab)) ??
    movableOf(held, drawn).at(-1)
  );
}

function shownBeforeList(held: HeldState, drawn: DrawnTabs): MainTab | undefined {
  const recent = choicesOn(held, drawn.taskId).recent ?? NO_TABS;

  for (const tab of [...recent].reverse()) {
    if (isOverviewTab(tab)) return tab;

    switch (tab.kind) {
      case STRIP_TAB_KIND.DRAFT:
        if (tab.draft === drawn.draft) return tab;
        continue;
      case STRIP_TAB_KIND.AGENT:
        if (held.closedAgents.includes(tab.agent)) continue;

        return undefined;
      default:
        return absurd(tab);
    }
  }

  return MAIN_TAB.OVERVIEW;
}

function withViewed(
  held: HeldState,
  taskId: string | undefined,
  viewed: readonly MainTab[],
): HeldState {
  return withChoices(held, taskId, (was) => {
    const recent = viewedLast(was.recent ?? NO_TABS, viewed, RECENT_KEPT);

    return recent === undefined ? was : { ...was, recent };
  });
}

function withOpened(held: HeldState, tab: MainTab, live: boolean): HeldState {
  if (isOverviewTab(tab) || tab.kind !== STRIP_TAB_KIND.AGENT) return held;
  const { agent } = tab;
  const closed = held.closedAgents.includes(agent);
  const opens = !live && !held.openArchived.includes(agent);

  if (!closed && !opens) return held;

  return {
    ...held,
    closedAgents: held.closedAgents.filter((each) => each !== agent),
    dozing: held.dozing.filter((each) => each !== agent),
    openArchived: opens
      ? [...held.openArchived, agent].slice(-OPEN_ARCHIVED_KEPT)
      : held.openArchived,
  };
}

function liveOn(drawn: DrawnTabs, on: string | undefined, tab: MainTab): boolean {
  return (
    isOverviewTab(tab) ||
    tab.kind !== STRIP_TAB_KIND.AGENT ||
    (on === drawn.taskId && drawn.agents !== undefined && drawn.agents.includes(tab.agent))
  );
}

function withLiveLetGo(held: HeldState, live: readonly string[]): HeldState {
  if (!held.openArchived.some((agent) => live.includes(agent))) return held;

  return { ...held, openArchived: held.openArchived.filter((agent) => !live.includes(agent)) };
}

function withWoken(held: HeldState, agents: readonly string[]): HeldState {
  const woken = held.dozing.filter((agent) => agents.includes(agent));

  if (woken.length === 0) return held;

  return {
    ...held,
    closedAgents: held.closedAgents.filter((agent) => !woken.includes(agent)),
    dozing: held.dozing.filter((agent) => !woken.includes(agent)),
  };
}

function withViewedAt(
  held: HeldState,
  taskId: string | undefined,
  viewed: readonly MainTab[],
  standing: readonly MainTab[],
  at: number,
): HeldState {
  return withChoices(held, taskId, (was) => {
    const viewedAt = stampedViewed(was.viewedAt ?? NO_STAMPS, viewed, standing, at, VIEWED_KEPT);

    return viewedAt === undefined ? was : { ...was, viewedAt };
  });
}

function withChosen(held: HeldState, tab: MainTab, drawn: DrawnTabs): HeldState {
  const shown = shownIn(held, drawn);
  const viewed = shown === undefined || sameTab(shown, tab) ? [tab] : [shown, tab];

  return withViewed(withOpened(held, tab, liveOn(drawn, drawn.taskId, tab)), drawn.taskId, viewed);
}

function withShown(
  held: HeldState,
  on: string,
  tab: MainTab,
  drawn: DrawnTabs,
  live: boolean,
): HeldState {
  if (on === drawn.taskId) return withChosen(held, tab, drawn);

  return withViewed(withOpened(held, tab, live || liveOn(drawn, on, tab)), on, [tab]);
}

function withAgentClosed(held: HeldState, tab: MainTab, dozing: boolean): HeldState {
  if (isOverviewTab(tab)) return held;

  switch (tab.kind) {
    case STRIP_TAB_KIND.AGENT:
      return {
        ...held,
        closedAgents: [...held.closedAgents, tab.agent].slice(-CLOSED_AGENTS_KEPT),
        dozing: [
          ...held.dozing.filter((agent) => agent !== tab.agent),
          ...(dozing ? [tab.agent] : []),
        ].slice(-CLOSED_AGENTS_KEPT),
        openArchived: held.openArchived.filter((agent) => agent !== tab.agent),
      };
    case STRIP_TAB_KIND.DRAFT:
      return held;
    default:
      return absurd(tab);
  }
}

function withoutTab(held: HeldState, tab: MainTab, drawn: DrawnTabs, dozing = false): HeldState {
  if (stripTabStays(tab)) return held;
  const before = stripOf(held, drawn);
  const closed = withAgentClosed(held, tab, dozing);

  const forgotten = withChoices(closed, drawn.taskId, (was) => ({
    ...was,
    recent: (was.recent ?? NO_TABS).filter((each) => !sameTab(each, tab)),
    ...(was.viewedAt === undefined ? undefined : { viewedAt: withoutViewedAt(was.viewedAt, tab) }),
  }));

  const shown = shownIn(held, drawn);

  if (shown === undefined || !sameTab(shown, tab)) return forgotten;
  const standing = stripOf(forgotten, drawn).filter((each) => !sameTab(each, tab));
  const recent = choicesOn(forgotten, drawn.taskId).recent ?? NO_TABS;
  const replacement = replacementOf(standing, recent, before, tab);

  return replacement === undefined ? forgotten : withViewed(forgotten, drawn.taskId, [replacement]);
}

function withTabAt(held: HeldState, tab: MainTab, to: number, drawn: DrawnTabs): HeldState {
  if (stripTabStays(tab)) return held;
  const movable = movableOf(held, drawn);
  const was = choicesOn(held, drawn.taskId).order ?? NO_TABS;
  const order = movedOrder(was, movable, tab, to);

  return order === undefined
    ? held
    : withChoices(held, drawn.taskId, (choices) => ({ ...choices, order }));
}

function keptTab(tab: MainTab): tab is Exclude<MainTab, DraftStripTab> {
  return stripTabKept(tab).column;
}

function stored(held: HeldState): MainTabsState {
  const kept = (tabs: readonly MainTab[] = NO_TABS) => {
    const each = tabs.filter(keptTab);

    return each.length === 0 ? undefined : each;
  };

  const stamped = (stamps: readonly ViewedAt<MainTab>[] = NO_STAMPS) => {
    const each = stamps.flatMap(({ tab, at }) => (keptTab(tab) ? [{ tab, at }] : []));

    return each.length === 0 ? undefined : each;
  };

  return {
    closedAgents: held.closedAgents,
    ...(held.dozing.length === 0 ? undefined : { dozing: held.dozing }),
    ...(held.openArchived.length === 0 ? undefined : { openArchived: held.openArchived }),
    tasks: Object.fromEntries(
      Object.entries(held.tasks).map(([task, { recent, order, viewedAt }]) => [
        task,
        { recent: kept(recent), order: kept(order), viewedAt: stamped(viewedAt) },
      ]),
    ),
  };
}

function storedText(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readStored(): HeldState {
  return Option.match(decodeKept(storedText(STORAGE_KEY)), {
    onNone: () => NOTHING_KEPT,
    onSome: ({ closedAgents, dozing, openArchived, tasks }): HeldState => ({
      closedAgents,
      dozing: dozing ?? [],
      openArchived: openArchived ?? [],
      tasks,
    }),
  });
}

function stagedOn(
  staged: HeldState,
  taskId: string | undefined,
  tab: MainTab | undefined,
): HeldState {
  if (tab === undefined || taskId === undefined || staged.tasks[taskId] !== undefined) {
    return staged;
  }

  return withViewed(staged, taskId, [tab]);
}

export function useMainTabs(
  fixture: { readonly tab: MainTab | undefined } | undefined,
  taskId: string | undefined,
  agents: readonly string[] | undefined,
  archived: readonly string[] | undefined,
  draft: string | undefined,
  awake: readonly string[],
): MainTabsControl {
  const [kept, setKept] = useState<HeldState>(readStored);
  const [staged, setStaged] = useState<HeldState>(NOTHING_KEPT);
  const [newTabAsked, setNewTabAsked] = useState(false);
  const staging = fixture !== undefined;
  const fixtureTab = fixture?.tab;

  const fixtureState = useMemo(
    () => stagedOn(staged, taskId, fixtureTab),
    [staged, taskId, fixtureTab],
  );

  const stood = staging ? fixtureState : kept;
  const state = useMemo(() => withWoken(stood, awake), [stood, awake]);
  const wakes = state !== stood;

  const update = useCallback(
    (change: (held: HeldState) => HeldState) =>
      staging ? setStaged((held) => change(stagedOn(held, taskId, fixtureTab))) : setKept(change),
    [staging, taskId, fixtureTab],
  );

  const drawn = useMemo(
    () => ({ taskId, agents, archived, draft }),
    [taskId, agents, archived, draft],
  );

  const letGo = agents?.some((agent) => state.openArchived.includes(agent)) === true;
  useEffect(() => {
    if (letGo) update((held) => withLiveLetGo(held, agents));
  }, [letGo, agents, update]);
  useEffect(() => {
    if (wakes) update((held) => withWoken(held, awake));
  }, [wakes, awake, update]);
  useEffect(() => {
    if (staging) return;

    try {
      window.localStorage.setItem(STORAGE_KEY, encodeStored(stored(kept)));
    } catch {}
  }, [staging, kept]);

  const tabs = useMemo(() => stripOf(state, drawn), [state, drawn]);

  const openAgents = useMemo(
    () => openAgentsOf(state, agents, archived),
    [state, agents, archived],
  );

  const onChoose = useCallback(
    (tab: MainTab) => update((held) => withChosen(held, tab, drawn)),
    [update, drawn],
  );

  const onShow = useCallback(
    (on: string, tab: MainTab, live = false) =>
      update((held) => withShown(held, on, tab, drawn, live)),
    [update, drawn],
  );

  const onClose = useCallback(
    (tab: MainTab) => update((held) => withoutTab(held, tab, drawn)),
    [update, drawn],
  );

  const onMove = useCallback(
    (tab: MainTab, to: number) => update((held) => withTabAt(held, tab, to, drawn)),
    [update, drawn],
  );

  const onNewTab = useCallback(() => setNewTabAsked(true), []);
  const onNewTabAnswered = useCallback(() => setNewTabAsked(false), []);

  const onViewedAt = useCallback(
    (on: string, viewed: readonly MainTab[], standing: readonly MainTab[], at: number) =>
      update((held) => withViewedAt(held, on, viewed, standing, at)),
    [update],
  );

  const onDoze = useCallback(
    (tab: AgentStripTab) => update((held) => withoutTab(held, tab, drawn, true)),
    [update, drawn],
  );

  return {
    tabs,
    tab: shownIn(state, drawn),
    returnTab: returnedTo(state, drawn),
    openAgents,
    newTabAsked,
    onChoose,
    onShow,
    onClose,
    onMove,
    onNewTab,
    onNewTabAnswered,
    viewedAt: choicesOn(state, taskId).viewedAt ?? NO_STAMPS,
    onViewedAt,
    onDoze,
  };
}
