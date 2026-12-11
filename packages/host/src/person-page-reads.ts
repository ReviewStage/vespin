import {
  PERSON_PAGE_AGENTS,
  PERSON_PAGE_TASKS,
  type TaskListLiveRows,
} from "@repo/features/task-list-live";
import {
  type WorkspaceMachine,
  workspaceMachinesAnswerSchema,
} from "@repo/features/workspace-wire";
import { Data, Schema } from "effect";
import type { AppPersonPage } from "./app-state.js";
import { type HeldKeeping, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";

export class PersonMachinesKey extends Data.Class<{
  readonly workspaceId: string;
  readonly userId: string;
}> {}

export class PersonPageKey extends Data.Class<{
  readonly workspaceId: string;
  readonly personId: string;
}> {}

interface PersonKeeping {
  readonly store: HeldKeptStore | undefined;
  readonly readerId: () => string | undefined;
}

const KEPT_PEOPLE = 20;

const personPageSchema = Schema.Struct({
  counts: Schema.Struct({
    assigned: Schema.Finite,
    created: Schema.Finite,
    agents: Schema.Finite,
  }),
});

function withoutUsage(machines: readonly WorkspaceMachine[]): readonly WorkspaceMachine[] {
  return machines.map(({ usage: _usage, ...machine }) => machine);
}

export function keptPersonMachines({
  store,
  readerId,
}: PersonKeeping): HeldKeeping<PersonMachinesKey, readonly WorkspaceMachine[]> {
  return store === undefined
    ? NOT_STORED
    : keptHeld(store, {
        read: "person-machines",
        version: 1,
        entries: KEPT_PEOPLE,
        keyOf: ({ workspaceId, userId }: PersonMachinesKey) =>
          JSON.stringify([readerId() ?? "", workspaceId, userId]),
        schema: workspaceMachinesAnswerSchema.fields.machines,
        keptOf: withoutUsage,
        rowsOf: withoutUsage,
      });
}

export function keptPersonPages({
  store,
  readerId,
}: PersonKeeping): HeldKeeping<PersonPageKey, AppPersonPage> {
  return store === undefined
    ? NOT_STORED
    : keptHeld(store, {
        read: "person-page",
        version: 1,
        entries: KEPT_PEOPLE,
        keyOf: ({ workspaceId, personId }: PersonPageKey) =>
          JSON.stringify([readerId() ?? "", workspaceId, personId]),
        schema: personPageSchema,
        keptOf: (page: AppPersonPage) => page,
        rowsOf: (page): AppPersonPage => page,
      });
}

type PersonTask = TaskListLiveRows["tasks"][number];

type PersonAgent = TaskListLiveRows["agents"][number];

type PersonCounts = AppPersonPage["counts"];

interface Ranked {
  readonly id: string;
  readonly at: number;
}

interface Slots {
  floor: Ranked | undefined;
  hidden: number;
}

interface PersonTrim {
  readonly kept: ReadonlySet<string>;
  readonly released: ReadonlySet<string>;
  readonly short: boolean;
}

export interface PersonSet {
  readonly answered: (
    rows: TaskListLiveRows,
    whole: boolean,
    gone: readonly string[],
    counts: PersonCounts | undefined,
  ) => PersonTrim;
}

function newestFirst(a: Ranked, b: Ranked): number {
  return b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}

function atOrAbove(row: Ranked, floor: Ranked | undefined): boolean {
  return floor === undefined || row.at > floor.at || (row.at === floor.at && row.id >= floor.id);
}

function slotted(
  slots: Slots,
  ranked: readonly Ranked[],
  bound: number,
  counted: number | undefined,
  whole: boolean,
): boolean {
  const last = ranked.length >= bound ? ranked[bound - 1] : undefined;
  const filled = Math.min(bound, ranked.length);

  if (whole) {
    slots.floor = last;
    slots.hidden = counted === undefined ? 0 : Math.max(0, Math.min(bound, counted) - filled);

    return false;
  }

  const proven = ranked.filter((row) => atOrAbove(row, slots.floor)).length;
  const short = counted !== undefined && proven < Math.min(bound, counted) - slots.hidden;

  if (!short && last !== undefined) slots.floor = last;

  return short;
}

export function personSet(personId: string): PersonSet {
  const tasks = new Map<string, PersonTask>();
  const agents = new Map<string, PersonAgent>();
  const assignedSlots: Slots = { floor: undefined, hidden: 0 };
  const createdSlots: Slots = { floor: undefined, hidden: 0 };
  const agentSlots: Slots = { floor: undefined, hidden: 0 };

  const release = (id: string) => {
    tasks.delete(id);
    agents.delete(id);

    for (const [agentId, agent] of agents) if (agent.taskId === id) agents.delete(agentId);
  };

  const trimmed = (counts: PersonCounts | undefined, whole: boolean): PersonTrim => {
    const ranked = (task: PersonTask) => ({ id: task.id, at: task.updatedAt });
    const newest = [...tasks.values()].toSorted((a, b) => newestFirst(ranked(a), ranked(b)));
    const assigned = newest.flatMap((task) => (task.assigneeId === personId ? [ranked(task)] : []));

    const created = newest.flatMap((task) =>
      task.ownerId === personId && task.assigneeId !== personId ? [ranked(task)] : [],
    );

    const theirs = [...agents.values()]
      .filter(
        (agent) =>
          (agent.worksFor ?? [agent.starterId]).includes(personId) && agent.archivedAt === null,
      )
      .toSorted((a, b) =>
        newestFirst({ id: a.id, at: a.createdAt }, { id: b.id, at: b.createdAt }),
      );

    const agentRanks = theirs.map((agent) => ({ id: agent.id, at: agent.createdAt }));

    const kept = new Set(
      [
        ...assigned.slice(0, PERSON_PAGE_TASKS).map((task) => task.id),
        ...created.slice(0, PERSON_PAGE_TASKS).map((task) => task.id),
        ...theirs.slice(0, PERSON_PAGE_AGENTS).flatMap((agent) => agent.taskId ?? []),
      ].filter((id) => tasks.has(id)),
    );

    const released = new Set([...tasks.keys()].filter((id) => !kept.has(id)));

    for (const id of released) release(id);

    for (const [agentId, agent] of agents) {
      if (agent.taskId === null || !kept.has(agent.taskId)) agents.delete(agentId);
    }

    const short = [
      slotted(assignedSlots, assigned, PERSON_PAGE_TASKS, counts?.assigned, whole),
      slotted(createdSlots, created, PERSON_PAGE_TASKS, counts?.created, whole),
      slotted(agentSlots, agentRanks, PERSON_PAGE_AGENTS, counts?.agents, whole),
    ].some(Boolean);

    return { kept, released, short };
  };

  return {
    answered: (rows, whole, gone, counts) => {
      if (whole) {
        tasks.clear();
        agents.clear();
      }

      for (const id of gone) release(id);

      for (const task of rows.tasks) tasks.set(task.id, task);

      for (const agent of rows.agents) agents.set(agent.id, agent);

      return trimmed(counts, whole);
    },
  };
}
