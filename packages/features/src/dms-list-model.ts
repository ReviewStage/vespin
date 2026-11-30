/**
 * dms-list-model.ts -- the DMs list as the iOS app's DMs tab stands it: the workspace's Managers and the agents the reader started, each once, unread first, then the reader's pins in pin order, then the rest in the reader's sort, with how many read unread for the tab's badge.
 *
 * A DM is a conversation the reader holds with one agent: a Manager of the
 * workspace (`workspace-managers-model.ts`), or an agent they started, on a
 * task or not. A Manager stands only among the workspace's Managers, so none
 * stands while the workspace has Managers off, whoever started it. A row reads
 * unread while its chat said something past the reader's mark of it
 * (`managerChatUnread`), while the reader marked it unread, or while it
 * waits on the reader (its threads needing them), so a coder, whose row
 * carries no mark of what it said, reads unread once it asks something of
 * the reader. The unread lead, newest moved first; the rest keep the
 * reader's pins first, in the order Pinned stands them (`pin-order.ts`),
 * and then the reader's sort (`sortedManagers`).
 */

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

/** An agent as the DMs list reads it. */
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

/** One row of the DMs list: its agent, whether it reads unread, whether the reader pinned it, and how many of its threads wait on the reader. */
export interface DmRow<Agent> {
  readonly agent: Agent;
  readonly unread: boolean;
  readonly pinned: boolean;
  readonly needsYou: number;
}

/** The DMs list, and how many of its rows read unread, which the tab's badge counts. */
export interface DmsList<Agent> {
  readonly rows: readonly DmRow<Agent>[];
  readonly unread: number;
}

/** What the DMs list is made from. */
export interface DmsListInput<Agent> {
  /** The workspace's unarchived Managers. */
  readonly managers: readonly Agent[];
  /** The agents the reader started in the workspace. */
  readonly started: readonly Agent[];
  /** The reader's pins of agents. */
  readonly pins: readonly TaskAgentPin[];
  /** How many threads wait on the reader, by the agent they stand under. */
  readonly waiting: ReadonlyMap<string, number>;
  /** The reader's sort of the rows neither unread nor pinned. */
  readonly sort: ManagerSort;
}

/** Whether `agent`'s DM reads unread for the reader, `needsYou` its threads waiting on them. */
function dmUnread(agent: DmAgent, needsYou: number): boolean {
  return needsYou > 0 || agent.markedUnread === true || managerChatUnread(agent);
}

/** The DMs list of `input`: every unarchived agent once, unread first, newest moved first among them, then the pinned in pin order, then the rest in the reader's sort. */
export function dmsListOf<Agent extends DmAgent>(input: DmsListInput<Agent>): DmsList<Agent> {
  const byId = new Map<string, Agent>();

  // Note that a Manager is taken from the workspace's Managers alone, which stand empty while its Managers experiment is off, so one the reader started stays hidden then too.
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
