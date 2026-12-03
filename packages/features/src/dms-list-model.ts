import type { ListedAgent } from "./agent-wire.js";
import { inPinOrder, type PinPlace } from "./pin-order.js";
import { agentLastMovedAt } from "./task-agents-model.js";
import type { TaskAgentPin } from "./task-wire.js";
import {
  isManager,
  type ManagerSort,
  managerChatUnread,
  sortedManagers,
} from "./workspace-managers-model.js";

type DmAgent = Pick<
  ListedAgent,
  | "id"
  | "kind"
  | "taskId"
  | "workspaceId"
  | "archivedAt"
  | "createdAt"
  | "title"
  | "status"
  | "runStartedAt"
  | "settledAt"
  | "saidAt"
  | "readThrough"
  | "markedUnread"
>;

export interface DmRow<Agent> {
  readonly agent: Agent;
  readonly unread: boolean;
  readonly pinned: boolean;
  readonly needsYou: number;
}

export interface DmsList<Agent> {
  readonly rows: readonly DmRow<Agent>[];
  readonly unread: number;
}

export interface DmsListInput<Agent> {
  readonly managers: readonly Agent[];
  readonly started: readonly Agent[];
  readonly pins: readonly TaskAgentPin[];
  readonly waiting: ReadonlyMap<string, number>;
  readonly sort: ManagerSort;
}

function dmUnread(agent: DmAgent, needsYou: number): boolean {
  return needsYou > 0 || agent.markedUnread === true || managerChatUnread(agent);
}

export function dmsListOf<Agent extends DmAgent>(input: DmsListInput<Agent>): DmsList<Agent> {
  const byId = new Map<string, Agent>();

  for (const agent of [...input.managers, ...input.started.filter((each) => !isManager(each))])
    if (agent.archivedAt === undefined && !byId.has(agent.id)) byId.set(agent.id, agent);

  const pinPlaces = new Map<string, PinPlace>(
    input.pins.map((pin) => [pin.agentId, { position: pin.pinPosition, at: pin.pinnedAt }]),
  );

  const rows = [...byId.values()].map((agent): DmRow<Agent> => {
    const needsYou = input.waiting.get(agent.id) ?? 0;

    return {
      agent,
      unread: dmUnread(agent, needsYou),
      pinned: pinPlaces.has(agent.id),
      needsYou,
    };
  });

  const unread: DmRow<Agent>[] = [];
  const pinnedRows: DmRow<Agent>[] = [];
  const restRows = new Map<string, DmRow<Agent>>();

  for (const row of rows) {
    if (row.unread) unread.push(row);
    else if (row.pinned) pinnedRows.push(row);
    else restRows.set(row.agent.id, row);
  }

  unread.sort((a, b) => agentLastMovedAt(b.agent) - agentLastMovedAt(a.agent));
  const pinned = inPinOrder(pinnedRows, (row) => pinPlaces.get(row.agent.id) ?? { at: 0 });

  const rest = sortedManagers(
    [...restRows.values()].map((row) => row.agent),
    input.sort,
  ).flatMap((agent) => restRows.get(agent.id) ?? []);

  return { rows: [...unread, ...pinned, ...rest], unread: unread.length };
}
