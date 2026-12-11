import { agentWorksForPerson, type ListedAgent } from "./agent-wire.js";
import { agentRowUnread, type UnreadPlace, type UnreadTask } from "./sidebar-agents-model.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import { isChiefOfStaff, isManager } from "./workspace-managers-model.js";

export interface DmRow {
  readonly agent: ListedAgent;
  readonly needsYou: number;
  readonly unread: boolean;
}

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
  readonly readerId: string | undefined;
  readonly needsYou: ReadonlyMap<string, number>;
  readonly taskById: ReadonlyMap<string, UnreadTask>;
  readonly place: UnreadPlace;
}): Dms {
  const { readerId, needsYou, taskById, place } = input;

  const rowOf = (agent: ListedAgent): DmRow => {
    const waiting = needsYou.get(agent.id) ?? 0;
    const task = agent.taskId === null ? undefined : taskById.get(agent.taskId);

    return { agent, needsYou: waiting, unread: waiting > 0 || agentRowUnread(agent, task, place) };
  };

  const byId = new Map([...input.agents, ...input.managers].map((agent) => [agent.id, agent]));

  const rows = [...byId.values()]
    .flatMap((agent) => (dmListed(agent, readerId) ? [rowOf(agent)] : []))
    .sort(newestSaidFirst);

  const chief = input.chief === undefined ? undefined : rowOf(input.chief);
  const unreadRows = rows.filter((row) => row.unread).length;

  return { chief, rows, unreadCount: unreadRows + (chief?.unread === true ? 1 : 0) };
}

export function dmsShown(dms: Dms, unreadOnly: boolean): readonly DmRow[] {
  const rows = unreadOnly ? dms.rows.filter((row) => row.unread) : dms.rows;

  return dms.chief === undefined ? rows : [dms.chief, ...rows];
}
