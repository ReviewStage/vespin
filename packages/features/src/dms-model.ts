import { agentWorksForPerson, type ListedAgent } from "./agent-wire.js";
import { agentRowUnread, type UnreadPlace, type UnreadTask } from "./sidebar-agents-model.js";
import { agentLastMovedAt } from "./task-agents-model.js";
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
  readonly byManager: ReadonlyMap<string, readonly ListedAgent[]>;
  readonly readerId: string | undefined;
  readonly needsYou: ReadonlyMap<string, number>;
  readonly taskById: ReadonlyMap<string, UnreadTask>;
  readonly place: UnreadPlace;
}): Dms {
  const { byManager, readerId, needsYou, taskById, place } = input;

  const rowOf = (agent: ListedAgent, nested: readonly DmRow[]): DmRow => {
    const waiting = needsYou.get(agent.id) ?? 0;
    const task = agent.taskId === null ? undefined : taskById.get(agent.taskId);
    const unread = waiting > 0 || agentRowUnread(agent, task, place);

    return { agent, needsYou: waiting, unread, nested };
  };

  const topOf = (agent: ListedAgent): DmRow =>
    rowOf(
      agent,
      (byManager.get(agent.id) ?? []).map((nested) => rowOf(nested, NO_ROWS)),
    );

  const byId = new Map([...input.agents, ...input.managers].map((agent) => [agent.id, agent]));
  const listed = [...byId.values()].filter((agent) => dmListed(agent, readerId));
  const heads = [...listed.filter(isManager), ...(input.chief === undefined ? [] : [input.chief])];

  const nestedIds = new Set(
    heads.flatMap((head) => (byManager.get(head.id) ?? []).map((agent) => agent.id)),
  );

  const rows = listed
    .flatMap((agent) => (nestedIds.has(agent.id) ? [] : [topOf(agent)]))
    .sort(newestSaidFirst);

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
