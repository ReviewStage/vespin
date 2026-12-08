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
        keptOf: (machines: readonly WorkspaceMachine[]) => machines,
        rowsOf: (machines): readonly WorkspaceMachine[] => machines,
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

export interface PersonTrim {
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

function newestFirst<Row extends { readonly id: string }>(at: (row: Row) => number) {
  return (a: Row, b: Row) => at(b) - at(a) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}

function shortOf(held: number, bound: number, counted: number): boolean {
  return held < Math.min(bound, counted);
}

export function personSet(personId: string): PersonSet {
  const tasks = new Map<string, PersonTask>();
  const agents = new Map<string, PersonAgent>();

  const release = (id: string) => {
    tasks.delete(id);
    agents.delete(id);

    for (const [agentId, agent] of agents) if (agent.taskId === id) agents.delete(agentId);
  };

  const trimmed = (counts: PersonCounts | undefined): PersonTrim => {
    const newest = [...tasks.values()].toSorted(newestFirst((task) => task.updatedAt));
    const assigned = newest.filter((task) => task.assigneeId === personId);

    const created = newest.filter(
      (task) => task.ownerId === personId && task.assigneeId !== personId,
    );

    const theirs = [...agents.values()]
      .filter((agent) => agent.starterId === personId && agent.archivedAt === null)
      .toSorted(newestFirst((agent) => agent.createdAt));

    const kept = new Set([
      ...assigned.slice(0, PERSON_PAGE_TASKS).map((task) => task.id),
      ...created.slice(0, PERSON_PAGE_TASKS).map((task) => task.id),
      ...theirs.slice(0, PERSON_PAGE_AGENTS).flatMap((agent) => agent.taskId ?? []),
    ]);

    const released = new Set([...tasks.keys()].filter((id) => !kept.has(id)));

    for (const id of released) release(id);

    const short =
      counts !== undefined &&
      (shortOf(assigned.length, PERSON_PAGE_TASKS, counts.assigned) ||
        shortOf(created.length, PERSON_PAGE_TASKS, counts.created) ||
        shortOf(theirs.length, PERSON_PAGE_AGENTS, counts.agents));

    return { released, short };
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

      return whole ? { released: new Set(), short: false } : trimmed(counts);
    },
  };
}
