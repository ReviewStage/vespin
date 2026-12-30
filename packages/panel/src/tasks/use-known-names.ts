import type { ListedAgent } from "@repo/features/agent-wire";
import type { Entity, KnownNames } from "@repo/features/entity-kind";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import type { LinkDestination } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import type { ManagerFace } from "@repo/features/manager-face";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import { mentionedAgentNames, modelLabel } from "@repo/features/model-label";
import type { CatalogModel } from "@repo/features/models-wire";
import { storedTitle } from "@repo/features/plain-words";
import type { TaskStatus, TaskSummary } from "@repo/features/task-wire";
import type { TasksView } from "@repo/features/tasks-view";
import { taskKey, typedTaskKeyOf } from "@repo/features/workspace-key";
import type { AppPages, AppStateSnapshot } from "@repo/host/app-state";
import { listenToGroups, rowKeysInGroup } from "@repo/host/task-list-row-readers";
import {
  and,
  type ChangeMessage,
  type Collection,
  eq,
  isUndefined,
  not,
  useLiveQuery,
} from "@tanstack/react-db";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useAutomation } from "../automation-directory.js";
import { useFeatureFlag } from "../feature-flags.js";
import { useMemberDirectory } from "../member-directory.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { memoizedSelect, selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { useMentionedPlace } from "./mentioned-place.js";

const NO_PEOPLE: ReadonlyMap<string, string> = new Map();

const cataloguedAgents = new WeakMap<
  ReadonlyMap<string, string>,
  { readonly models: readonly CatalogModel[]; readonly agents: ReadonlyMap<string, string> }
>();

function agentsNamedBy(
  agents: ReadonlyMap<string, string>,
  agentModels: ReadonlyMap<string, string>,
  models: readonly CatalogModel[] | undefined,
): ReadonlyMap<string, string> {
  if (models === undefined) return agents;
  const held = cataloguedAgents.get(agents);

  if (held?.models === models) return held.agents;
  const named = new Map(agents);

  for (const [agentId, name] of agents) {
    const model = agentModels.get(agentId);

    if (model !== undefined && name === modelLabel(model))
      named.set(agentId, modelLabel(model, models));
  }

  cataloguedAgents.set(agents, { models, agents: named });

  return named;
}

function pageNamesOf(pages: AppPages): ReadonlyMap<string, string> {
  const held = Object.values(pages).flatMap((owner) => Object.values(owner));

  return new Map(held.flatMap((read) => read.rows ?? []).map((page) => [page.id, page.title]));
}

interface PlaceNames {
  readonly pages: ReadonlyMap<string, string>;
  readonly inboxItems: ReadonlyMap<string, string>;
}

const NO_NAMES: ReadonlyMap<string, string> = new Map();

const selectPlaceNames = memoizedSelect(
  (state) => [state[LIVE_READ.PAGES], state.inbox],
  (pages, inbox): PlaceNames => ({
    pages: pageNamesOf(pages),
    inboxItems: itemTitlesIn(inbox),
  }),
);

interface PlaceTitles {
  readonly page: string | undefined;
  readonly item: string | undefined;
}

const NO_TITLES: PlaceTitles = { page: undefined, item: undefined };

const PAGE_TITLES = new WeakMap<AppPages, ReadonlyMap<string, string>>();

const ITEM_TITLES = new WeakMap<AppStateSnapshot["inbox"], ReadonlyMap<string, string>>();

function pageTitlesIn(pages: AppPages): ReadonlyMap<string, string> {
  const kept = PAGE_TITLES.get(pages);

  if (kept !== undefined) return kept;
  const titles = pageNamesOf(pages);
  PAGE_TITLES.set(pages, titles);

  return titles;
}

function itemTitlesIn(inbox: AppStateSnapshot["inbox"]): ReadonlyMap<string, string> {
  const kept = ITEM_TITLES.get(inbox);

  if (kept !== undefined) return kept;

  const titles = new Map(
    inbox.waiting
      .flatMap((task) => task.items)
      .flatMap((item) => {
        const name = storedTitle(item.title);

        return name === "" ? [] : [[item.id, name] as const];
      }),
  );

  ITEM_TITLES.set(inbox, titles);

  return titles;
}

function placeTitlesOf(
  state: AppStateSnapshot,
  ids: Pick<NamedIds, "pageId" | "itemId">,
): PlaceTitles {
  const page =
    ids.pageId === undefined ? undefined : pageTitlesIn(state[LIVE_READ.PAGES]).get(ids.pageId);

  const item = ids.itemId === undefined ? undefined : itemTitlesIn(state.inbox).get(ids.itemId);

  return page === undefined && item === undefined ? NO_TITLES : { page, item };
}

const NO_PLACE_NAMES: PlaceNames = {
  pages: NO_NAMES,
  inboxItems: NO_NAMES,
};

interface Derivation<Value> {
  readonly listen: (heard: () => void) => () => void;
  readonly read: () => Value;
}

function derivationOf<Row extends object, Value extends object>(
  collection: Collection<Row, string>,
  derive: (rows: Iterable<Row>) => Value,
  moves: (held: Value, change: ChangeMessage<Row, string>) => boolean,
): Derivation<Value> {
  let held: Value | undefined;
  let stop: (() => void) | undefined;
  const listeners = new Set<() => void>();

  const follow = (): void => {
    if (stop !== undefined) return;

    const subscription = collection.subscribeChanges(
      (changes) => {
        const was = held;

        if (was === undefined || !changes.some((change) => moves(was, change))) return;
        held = undefined;

        for (const hear of listeners) hear();
      },
      { includeInitialState: true },
    );

    stop = () => subscription.unsubscribe();
  };

  return {
    listen: (heard) => {
      follow();
      listeners.add(heard);

      return () => {
        listeners.delete(heard);

        if (listeners.size > 0) return;
        stop?.();
        stop = undefined;
        held = undefined;
      };
    },
    read: () => {
      follow();
      held ??= derive(collection.values());

      return held;
    },
  };
}

function sharedOf<Key extends object, Value>(
  made: WeakMap<Key, Value>,
  key: Key,
  make: (key: Key) => Value,
): Value {
  const held = made.get(key) ?? make(key);
  made.set(key, held);

  return held;
}

function useDerived<Value>(derivation: Derivation<Value>): Value {
  return useSyncExternalStore(derivation.listen, derivation.read, derivation.read);
}

interface AgentNames {
  readonly agents: ReadonlyMap<string, string>;
  readonly agentModels: ReadonlyMap<string, string>;
  readonly automations: ReadonlyMap<string, string>;
}

interface TaskNumber {
  readonly workspaceId: string;
  readonly number: number;
}

const taskNames = new WeakMap<
  Collection<TaskSummary, string>,
  Derivation<ReadonlyMap<string, string>>
>();

type AgentNamesHeld = WeakMap<Collection<ListedAgent, string>, Derivation<AgentNames>>;

const agentTitles: AgentNamesHeld = new WeakMap();

const agentPersonalNames: AgentNamesHeld = new WeakMap();

const taskNumbers = new WeakMap<
  Collection<TaskSummary, string>,
  Derivation<ReadonlyMap<string, TaskNumber>>
>();

function taskNamesOf(tasks: Collection<TaskSummary, string>) {
  return sharedOf(taskNames, tasks, (collection) =>
    derivationOf(
      collection,
      (rows) => new Map(Array.from(rows, (task) => [task.id, task.name])),
      (held, change) =>
        change.type === "delete"
          ? held.has(change.key)
          : held.get(change.key) !== change.value.name,
    ),
  );
}

function agentNamesOf(agents: Collection<ListedAgent, string>, personalNames: boolean) {
  return sharedOf(personalNames ? agentPersonalNames : agentTitles, agents, (collection) =>
    derivationOf(
      collection,
      (rows): AgentNames => {
        const named = new Map<string, string>();
        const agentModels = new Map<string, string>();
        const automations = new Map<string, string>();

        for (const agent of rows) {
          named.set(agent.id, mentionedAgentNames(agent, personalNames).name);
          agentModels.set(agent.id, agent.model);

          if (agent.automationId !== undefined && agent.automationName !== undefined) {
            automations.set(agent.automationId, agent.automationName);
          }
        }

        return { agents: named, agentModels, automations };
      },
      (held, change) => {
        if (change.type === "delete") return held.agents.has(change.key);
        const agent = change.value;
        const was = change.previousValue;

        return (
          held.agents.get(change.key) !== mentionedAgentNames(agent, personalNames).name ||
          held.agentModels.get(change.key) !== agent.model ||
          (was !== undefined &&
            (was.automationId !== agent.automationId ||
              was.automationName !== agent.automationName)) ||
          (agent.automationId !== undefined &&
            agent.automationName !== undefined &&
            !held.automations.has(agent.automationId))
        );
      },
    ),
  );
}

function taskNumbersOf(tasks: Collection<TaskSummary, string>) {
  return sharedOf(taskNumbers, tasks, (collection) =>
    derivationOf(
      collection,
      (rows) => {
        const numbers = new Map<string, TaskNumber>();

        for (const task of rows) {
          if (task.number !== undefined) {
            numbers.set(task.id, { workspaceId: task.workspaceId, number: task.number });
          }
        }

        return numbers;
      },
      (held, change) => {
        const was = held.get(change.key);

        if (change.type === "delete") return was !== undefined;

        return (
          was?.number !== change.value.number ||
          (was !== undefined && was.workspaceId !== change.value.workspaceId)
        );
      },
    ),
  );
}

interface HeldNames {
  readonly tasks: ReadonlyMap<string, string>;
  readonly agents: AgentNames;
  readonly place: PlaceNames;
  readonly names: KnownNames;
}

let heldNames: HeldNames | undefined;

function heldNamesOf(
  tasks: ReadonlyMap<string, string>,
  agents: AgentNames,
  place: PlaceNames,
): KnownNames {
  if (heldNames?.tasks === tasks && heldNames.agents === agents && heldNames.place === place) {
    return heldNames.names;
  }

  const names = { ...place, ...agents, tasks, people: NO_PEOPLE };
  heldNames = { tasks, agents, place, names };

  return names;
}

const NO_KEY_TARGETS: ReadonlyMap<string, string> = new Map();

const NO_WORKSPACES: TasksView["workspaces"] = [];

function sameTargets(
  held: ReadonlyMap<string, string>,
  next: ReadonlyMap<string, string>,
): boolean {
  if (held.size !== next.size) return false;

  for (const [key, target] of held) if (next.get(key) !== target) return false;

  return true;
}

function keyTargetsOf(
  numbers: ReadonlyMap<string, TaskNumber>,
  listed: TasksView["workspaces"],
): ReadonlyMap<string, string> {
  const workspaces = new Map(listed.map((workspace) => [workspace.id, workspace]));
  const targets = new Map<string, string>();
  const shared = new Set<string>();

  for (const [taskId, { workspaceId, number }] of numbers) {
    const workspace = workspaces.get(workspaceId);

    if (workspace === undefined) continue;
    const key = taskKey(workspace.name, number);

    if (targets.has(key)) shared.add(key);
    const place = { workspace: workspace.slug ?? "", repository: null };
    targets.set(key, encodeMention({ kind: MENTION_KIND.TASK, taskId }, place));
  }

  for (const key of shared) targets.delete(key);

  return targets.size === 0 ? NO_KEY_TARGETS : targets;
}

interface HeldKeyTargets {
  readonly numbers: ReadonlyMap<string, TaskNumber> | undefined;
  readonly workspaces: TasksView["workspaces"] | undefined;
  readonly targets: ReadonlyMap<string, string>;
}

let heldKeyTargets: HeldKeyTargets = {
  numbers: undefined,
  workspaces: undefined,
  targets: NO_KEY_TARGETS,
};

function keyTargetsFor(
  numbers: ReadonlyMap<string, TaskNumber>,
  workspaces: TasksView["workspaces"],
): ReadonlyMap<string, string> {
  if (heldKeyTargets.numbers === numbers && heldKeyTargets.workspaces === workspaces) {
    return heldKeyTargets.targets;
  }

  const next = keyTargetsOf(numbers, workspaces);
  const targets = sameTargets(heldKeyTargets.targets, next) ? heldKeyTargets.targets : next;
  heldKeyTargets = { numbers, workspaces, targets };

  return targets;
}

function usePeople(): ReadonlyMap<string, string> {
  const { members, former } = useMemberDirectory();

  return useMemo(
    () =>
      members === undefined && former === undefined
        ? NO_PEOPLE
        : new Map([...(former ?? []), ...(members ?? [])].map((each) => [each.userId, each.name])),
    [members, former],
  );
}

function useAutomationsNamed(
  held: ReadonlyMap<string, string>,
  automationId: string | undefined,
): ReadonlyMap<string, string> {
  const automation = useAutomation(automationId)?.automation;

  return useMemo(
    () => (automation === undefined ? held : new Map([...held, [automation.id, automation.name]])),
    [held, automation],
  );
}

export function useWordTargets(): ReadonlyMap<string, string> {
  const numbers = useDerived(taskNumbersOf(useTaskListCollections().tasks));
  const workspaces = useAppStateSlice(selectWorkspaces) ?? NO_WORKSPACES;

  return keyTargetsFor(numbers, workspaces);
}

function numberGroup(task: TaskSummary): string | undefined {
  return task.number?.toString();
}

function wordTargetIn(
  tasks: Collection<TaskSummary, string>,
  workspaces: TasksView["workspaces"],
  key: string,
  number: number,
): string | undefined {
  const named = [...rowKeysInGroup(tasks, numberGroup, `${number}`)].flatMap((taskId) => {
    const workspaceId = tasks.get(taskId)?.workspaceId;
    const workspace = workspaces.find((each) => each.id === workspaceId);

    return workspace !== undefined && taskKey(workspace.name, number) === key
      ? [{ taskId, workspace: workspace.slug ?? "" }]
      : [];
  });

  const [only, ...others] = named;

  if (only === undefined || others.length > 0) return undefined;

  return encodeMention(
    { kind: MENTION_KIND.TASK, taskId: only.taskId },
    { workspace: only.workspace, repository: null },
  );
}

export function useWordTarget(key: string): string | undefined {
  const { tasks } = useTaskListCollections();
  const workspaces = useAppStateSlice(selectWorkspaces) ?? NO_WORKSPACES;
  const number = typedTaskKeyOf(key)?.number;

  const listen = useCallback(
    (heard: () => void) =>
      number === undefined
        ? () => undefined
        : listenToGroups(tasks, numberGroup, (touched) => {
            if (touched.has(`${number}`)) heard();
          }),
    [tasks, number],
  );

  const read = (): string | undefined =>
    number === undefined ? undefined : wordTargetIn(tasks, workspaces, key, number);

  return useSyncExternalStore(listen, read, read);
}

export function useTaskStatus(taskId: string | undefined): TaskStatus | undefined {
  return useTaskListRow(useTaskListCollections().tasks, taskId)?.status;
}

export function useAgentFace(agentId: string | undefined): ManagerFace | undefined {
  return useTaskListRow(useTaskListCollections().agents, agentId)?.face;
}

export function useAgentStanding(
  agentId: string,
): Pick<ListedAgent, "status" | "turn"> | undefined {
  return useTaskListRow(useTaskListCollections().agents, agentId);
}

export function useKnownNames(automationId?: string): KnownNames {
  const collections = useTaskListCollections();
  const tasks = useDerived(taskNamesOf(collections.tasks));
  const personalNames = useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME) === true;
  const listed = useDerived(agentNamesOf(collections.agents, personalNames));
  const place = useAppStateSlice(selectPlaceNames) ?? NO_PLACE_NAMES;
  const held = heldNamesOf(tasks, listed, place);
  const agents = agentsNamedBy(held.agents, held.agentModels, useMentionedPlace().models);
  const people = usePeople();
  const automations = useAutomationsNamed(held.automations, automationId);

  return useMemo(
    () =>
      people === held.people && automations === held.automations && agents === held.agents
        ? held
        : { ...held, agents, people, automations },
    [held, agents, people, automations],
  );
}

interface NamedIds {
  readonly taskId: string | undefined;
  readonly agentId: string | undefined;
  readonly automationId: string | undefined;
  readonly pageId: string | undefined;
  readonly itemId: string | undefined;
}

function namedIdsOf(named: Entity | LinkDestination): NamedIds {
  return {
    taskId: "taskId" in named ? named.taskId : "taskId" in named ? named.taskId : undefined,
    agentId: "agentId" in named ? named.agentId : undefined,
    automationId: "automationId" in named ? named.automationId : undefined,
    pageId: "pageId" in named ? named.pageId : undefined,
    itemId: "itemId" in named ? named.itemId : undefined,
  };
}

function useStartedByName(automationId: string | undefined): string | undefined {
  const { agents } = useTaskListCollections();

  const { data } = useLiveQuery({
    query: (q) =>
      automationId === undefined
        ? undefined
        : q
            .from({ agent: agents })
            .where(({ agent }) =>
              and(eq(agent.automationId, automationId), not(isUndefined(agent.automationName))),
            )
            .findOne(),
  });

  return data?.automationName;
}

export function useNamesOf(named: Entity | LinkDestination): KnownNames {
  const ids = namedIdsOf(named);
  const { tasks, agents } = useTaskListCollections();
  const task = useTaskListRow(tasks, ids.taskId);
  const agent = useTaskListRow(agents, ids.agentId);
  const startedBy = useStartedByName(ids.automationId);
  const models = useMentionedPlace().models;
  const personalNames = useFeatureFlag(FEATURE_FLAG.MANAGER_PERSONAL_NAME) === true;
  const { pageId, itemId } = ids;

  const selectTitles = useCallback(
    (state: AppStateSnapshot) => placeTitlesOf(state, { pageId, itemId }),
    [pageId, itemId],
  );

  const titles = useAppStateSlice(selectTitles) ?? NO_TITLES;

  const place = useMemo(
    (): PlaceNames => ({
      pages:
        pageId === undefined || titles.page === undefined
          ? NO_NAMES
          : new Map([[pageId, titles.page]]),
      inboxItems:
        itemId === undefined || titles.item === undefined
          ? NO_NAMES
          : new Map([[itemId, titles.item]]),
    }),
    [titles, pageId, itemId],
  );

  const people = usePeople();

  const held = useMemo(
    () =>
      ids.automationId === undefined || startedBy === undefined
        ? NO_NAMES
        : new Map([[ids.automationId, startedBy]]),
    [ids.automationId, startedBy],
  );

  const automations = useAutomationsNamed(held, ids.automationId);

  return useMemo(
    () => ({
      ...place,
      tasks: task === undefined ? NO_NAMES : new Map([[task.id, task.name]]),
      agents:
        agent === undefined
          ? NO_NAMES
          : new Map([[agent.id, mentionedAgentNames(agent, personalNames, models).name]]),
      agentModels: agent === undefined ? NO_NAMES : new Map([[agent.id, agent.model]]),
      people,
      automations,
    }),
    [place, task, agent, personalNames, models, people, automations],
  );
}
