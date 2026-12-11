import { agentWorksForPerson, type ListedAgent } from "./agent-wire.js";
import { managerOfAgent } from "./manager-of-agent.js";
import { agentRowUnread, type UnreadPlace, type UnreadTask } from "./sidebar-agents-model.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import type { TaskSummary } from "./task-wire.js";
import { isChiefOfStaff, isManager } from "./workspace-managers-model.js";

export interface DmRow {
  readonly agent: ListedAgent;
  readonly needsYou: number;
  readonly unread: boolean;
  readonly nested: readonly DmRow[];
}

const NO_ROWS: readonly DmRow[] = [];

export interface Dms {
  readonly chief: DmRow | undefined;
  readonly rows: readonly DmRow[];
  readonly unreadCount: number;
}

function dmSaidAt(agent: ListedAgent): number {
  return (isManager(agent) ? agent.saidAt : undefined) ?? agentLastMovedAt(agent);
}

function newestSaidFirst(a: DmRow, b: DmRow): number {
  return dmSaidAt(b.agent) - dmSaidAt(a.agent) || a.agent.id.localeCompare(b.agent.id);
}

function dmListed(agent: ListedAgent, readerId: string | undefined): boolean {
  if (agent.archivedAt !== undefined || isChiefOfStaff(agent)) return false;

  if (isManager(agent)) return true;

  return readerId !== undefined && agentWorksForPerson(agent, readerId);
}

export function dmsOf(input: {
  readonly agents: readonly ListedAgent[];
  readonly managers: readonly ListedAgent[];
  readonly chief: ListedAgent | undefined;
  readonly taskManagers: ReadonlyMap<string, Pick<TaskSummary, "manager">>;
  readonly readerId: string | undefined;
  readonly needsYou: ReadonlyMap<string, number>;
  readonly taskById: ReadonlyMap<string, UnreadTask>;
  readonly place: UnreadPlace;
}): Dms {
  const { taskManagers, readerId, needsYou, taskById, place } = input;

  const rowOf = (agent: ListedAgent, nested: readonly DmRow[]): DmRow => {
    const waiting = needsYou.get(agent.id) ?? 0;
    const task = agent.taskId === null ? undefined : taskById.get(agent.taskId);
    const unread = waiting > 0 || agentRowUnread(agent, task, place);

    return { agent, needsYou: waiting, unread, nested };
  };

  const byId = new Map([...input.agents, ...input.managers].map((agent) => [agent.id, agent]));
  const listed = [...byId.values()].filter((agent) => dmListed(agent, readerId));
  const heads = [...listed.filter(isManager), ...(input.chief === undefined ? [] : [input.chief])];
  const headIds = new Set(heads.map((head) => head.id));
  const nestedByHead = new Map<string, DmRow[]>();
  const tops: ListedAgent[] = [];

  for (const agent of listed) {
    const headId = isManager(agent) ? undefined : managerOfAgent(agent, taskManagers, headIds);
    const nested = headId === undefined ? undefined : nestedByHead.get(headId);

    if (headId === undefined || !headIds.has(headId)) tops.push(agent);
    else if (nested === undefined) nestedByHead.set(headId, [rowOf(agent, NO_ROWS)]);
    else nested.push(rowOf(agent, NO_ROWS));
  }

  const topOf = (agent: ListedAgent): DmRow =>
    rowOf(agent, (nestedByHead.get(agent.id) ?? []).toSorted(newestSaidFirst));

  const rows = tops.map(topOf).sort(newestSaidFirst);

  const chief = input.chief === undefined ? undefined : topOf(input.chief);

  const drawn = [...(chief === undefined ? [] : [chief]), ...rows];

  const unreadCount = drawn
    .flatMap((row) => [row, ...row.nested])
    .filter((row) => row.unread).length;

  return { chief, rows, unreadCount };
}

function unreadShown(row: DmRow): readonly DmRow[] {
  const nested = row.nested.filter((agent) => agent.unread);

  return row.unread || nested.length > 0 ? [{ ...row, nested }] : [];
}

export function dmsShown(dms: Dms, unreadOnly: boolean): readonly DmRow[] {
  const rows = unreadOnly ? dms.rows.flatMap(unreadShown) : dms.rows;

  if (dms.chief === undefined) return rows;

  const chief = unreadOnly
    ? { ...dms.chief, nested: dms.chief.nested.filter((row) => row.unread) }
    : dms.chief;

  return [chief, ...rows];
}
