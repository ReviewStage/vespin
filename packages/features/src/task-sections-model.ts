import type { ListedAgent } from "./agent-wire.js";
import {
  inPinOrder,
  type PinPlace,
  pinPositionsForInsert,
  pinPositionsForMove,
} from "./pin-order.js";
import { taskFinished } from "./task-list-model.js";
import {
  type AgentSectionEntry,
  TASK_SECTION_ICON_COLOR,
  TASK_SECTION_WRITE,
  type TaskSection,
  type TaskSectionEntry,
  type TaskSectionIconColor,
  type TaskSections,
  type TaskSectionWrite,
} from "./task-section-wire.js";
import { applySectionWrite, entryFor } from "./task-section-writes.js";
import type { TaskSummary } from "./task-wire.js";

export const NEW_SECTION = "New section";

export const SECTION_ICON_ACT = { CHANGE: "Change icon", ADD: "Add icon" } as const;

export const REMOVE_SECTION_ICON = "Remove icon";

export const SECTION_ICON_COLOR_WORDS = {
  [TASK_SECTION_ICON_COLOR.RED]: "Red",
  [TASK_SECTION_ICON_COLOR.ORANGE]: "Orange",
  [TASK_SECTION_ICON_COLOR.YELLOW]: "Yellow",
  [TASK_SECTION_ICON_COLOR.GREEN]: "Green",
  [TASK_SECTION_ICON_COLOR.TEAL]: "Teal",
  [TASK_SECTION_ICON_COLOR.BLUE]: "Blue",
  [TASK_SECTION_ICON_COLOR.PURPLE]: "Purple",
  [TASK_SECTION_ICON_COLOR.PINK]: "Pink",
} as const satisfies Record<TaskSectionIconColor, string>;

export function textInkWords(dark: boolean): string {
  return dark ? "White" : "Black";
}

export function sectionGlyphWords(glyph: string): string {
  const words = glyph.split("-").join(" ");

  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const SECTION_DELETED = "Section deleted";

export const MOVE_TO_SECTION = "Move to section";

export const REMOVE_FROM_SECTION = "Remove from section";

export const SECTION_WRITE_FAILED_NOTE = "Your sections could not be changed. Try again.";

export const NO_TASK_SECTIONS: TaskSections = { sections: [], entries: [], agentEntries: [] };

export type SectionEntry = TaskSectionEntry | AgentSectionEntry;

export type SectionMember = { readonly taskId: string } | { readonly agentId: string };

function sameMember(a: SectionMember, b: SectionMember): boolean {
  return "taskId" in a
    ? "taskId" in b && a.taskId === b.taskId
    : "agentId" in b && a.agentId === b.agentId;
}

function placeWrite(
  member: SectionMember,
  sectionId: string | null,
  position?: string,
): TaskSectionWrite {
  const where = position === undefined ? undefined : { position };

  return "taskId" in member
    ? { kind: TASK_SECTION_WRITE.PLACE, taskId: member.taskId, sectionId, ...where }
    : { kind: TASK_SECTION_WRITE.PLACE_AGENT, agentId: member.agentId, sectionId, ...where };
}

function memberEntry(member: SectionMember, sectionId: string, addedAt: number): SectionEntry {
  return "taskId" in member
    ? entryFor(member.taskId, sectionId, addedAt)
    : { agentId: member.agentId, sectionId, addedAt };
}

const sectionPlace = (section: TaskSection): PinPlace => ({
  position: section.position,
  at: section.createdAt,
});

const entryPlace = (entry: SectionEntry): PinPlace => ({
  position: entry.position,
  at: entry.addedAt,
});

export function workspaceSections(state: TaskSections, workspaceId: string): TaskSection[] {
  return inPinOrder(
    state.sections.filter((section) => section.workspaceId === workspaceId),
    sectionPlace,
  );
}

export function sectionEntries(state: TaskSections): ReadonlyMap<string, TaskSectionEntry> {
  return new Map(state.entries.map((entry) => [entry.taskId, entry]));
}

export function sectionOfTask(state: TaskSections, taskId: string): string | undefined {
  return state.entries.find((entry) => entry.taskId === taskId)?.sectionId;
}

export function sectionOfAgent(state: TaskSections, agentId: string): string | undefined {
  return state.agentEntries.find((entry) => entry.agentId === agentId)?.sectionId;
}

export function sectionOfMember(state: TaskSections, member: SectionMember): string | undefined {
  return "taskId" in member
    ? sectionOfTask(state, member.taskId)
    : sectionOfAgent(state, member.agentId);
}

export function sectionOrder(state: TaskSections, sectionId: string): TaskSectionEntry[] {
  return inPinOrder(
    state.entries.filter((entry) => entry.sectionId === sectionId),
    entryPlace,
  );
}

export function sectionRows(state: TaskSections, sectionId: string): SectionEntry[] {
  const held = (entry: SectionEntry) => entry.sectionId === sectionId;

  return inPinOrder(
    [...state.entries.filter(held), ...state.agentEntries.filter(held)],
    entryPlace,
  );
}

export function sectionTaskIds(state: TaskSections, sectionId: string): string[] {
  return sectionOrder(state, sectionId).map((entry) => entry.taskId);
}

export function sectionMoveWrites(
  sections: readonly TaskSection[],
  from: number,
  to: number,
): TaskSectionWrite[] {
  return [...pinPositionsForMove(sections, from, to, sectionPlace)].map(([section, position]) => ({
    kind: TASK_SECTION_WRITE.MOVE,
    id: section.id,
    position,
  }));
}

function entryMoveWrites(
  order: readonly SectionEntry[],
  sectionId: string,
  from: number,
  to: number,
): TaskSectionWrite[] {
  return [...pinPositionsForMove(order, from, to, entryPlace)].map(([entry, position]) =>
    placeWrite(entry, sectionId, position),
  );
}

export function placeMemberWrites(
  order: readonly SectionEntry[],
  member: SectionMember,
  sectionId: string,
  to: number,
  now: number,
): TaskSectionWrite[] {
  const from = order.findIndex((entry) => sameMember(entry, member));
  const at = Math.max(0, Math.min(to, order.length - (from < 0 ? 0 : 1)));

  if (from >= 0) return entryMoveWrites(order, sectionId, from, at);
  const moving = memberEntry(member, sectionId, now);
  const positions = pinPositionsForMove([moving, ...order], 0, at, entryPlace);
  const first = placeWrite(member, sectionId, positions.get(moving));

  const rest = [...positions].flatMap(([entry, position]) =>
    entry === moving ? [] : [placeWrite(entry, sectionId, position)],
  );

  return [first, ...rest];
}

export function placeWrites(
  order: readonly SectionEntry[],
  taskId: string,
  sectionId: string,
  to: number,
  now: number,
): TaskSectionWrite[] {
  return placeMemberWrites(order, { taskId }, sectionId, to, now);
}

export function newSectionWrites(
  id: string,
  title: string,
  listedWorkspaceId: string,
  task: { readonly id: string; readonly workspaceId: string } | undefined,
  now: number,
): TaskSectionWrite[] {
  const workspaceId = task?.workspaceId ?? listedWorkspaceId;
  const placed = task === undefined ? [] : placeWrites([], task.id, id, 0, now);

  return [{ kind: TASK_SECTION_WRITE.CREATE, id, workspaceId, title: title.trim() }, ...placed];
}

function placeAllMembers(
  state: TaskSections,
  members: readonly SectionMember[],
  sectionId: string,
  now: number,
): TaskSectionWrite[] {
  let order = sectionRows(state, sectionId).filter(
    (entry) => !members.some((member) => sameMember(entry, member)),
  );

  const writes: TaskSectionWrite[] = [];

  for (const member of [...members].reverse()) {
    const entry = memberEntry(member, sectionId, now);
    const positions = pinPositionsForInsert(order, entry, 0, entryPlace);
    order = [entry, ...order].map((each) => {
      const position = positions.get(each);

      return position === undefined ? each : { ...each, position };
    });

    for (const [each, position] of positions) {
      writes.push(placeWrite(each, sectionId, position));
    }
  }

  return writes;
}

export function restoreWrites(
  before: TaskSections,
  current: TaskSections,
  members: readonly SectionMember[],
  movedTo: string | null,
  now: number,
): TaskSectionWrite[] {
  const due = members.filter((member) => (sectionOfMember(current, member) ?? null) === movedTo);
  const writes: TaskSectionWrite[] = [];
  const orders = new Map<string, SectionEntry[]>();

  const back = due.map((member) => {
    const from = sectionOfMember(before, member);
    const was = from === undefined ? [] : sectionRows(before, from);

    return { member, from, was, at: was.findIndex((entry) => sameMember(entry, member)) };
  });

  for (const { member, from, was, at } of back.sort((a, b) => a.at - b.at)) {
    if (from === undefined) {
      writes.push(placeWrite(member, null));
      continue;
    }

    const order = orders.get(from) ?? sectionRows(current, from);

    const above = was
      .slice(0, at)
      .filter((entry) => order.some((each) => sameMember(each, entry))).length;

    const entry = memberEntry(member, from, now);
    const positions = pinPositionsForInsert(order, entry, above, entryPlace);
    const next = [...order];
    next.splice(Math.min(above, order.length), 0, entry);
    orders.set(
      from,
      next.map((each) => {
        const position = positions.get(each);

        return position === undefined ? each : { ...each, position };
      }),
    );

    for (const [each, position] of positions) {
      writes.push(placeWrite(each, from, position));
    }
  }

  return writes;
}

export function undeleteWrites(
  before: TaskSections,
  current: TaskSections,
  section: TaskSection,
  now: number,
): TaskSectionWrite[] {
  const { id, workspaceId, title, icon } = section;

  const made: TaskSectionWrite = {
    kind: TASK_SECTION_WRITE.CREATE,
    id,
    workspaceId,
    title,
    ...(icon === undefined ? undefined : { icon }),
  };

  const gone = applySectionWrite(current, { kind: TASK_SECTION_WRITE.DELETE, id }, now);
  const remade = applySectionWrite(gone, made, now);
  const was = workspaceSections(before, workspaceId).findIndex((each) => each.id === id);
  const order = workspaceSections(remade, workspaceId);
  const from = order.findIndex((each) => each.id === id);
  const at = Math.min(Math.max(was, 0), order.length - 1);
  const moved = from === at ? [] : sectionMoveWrites(order, from, at);

  const members = sectionRows(before, id).filter(
    (entry) => sectionOfMember(gone, entry) === undefined,
  );

  return [made, ...moved, ...placeAllMembers(remade, members, id, now)];
}

export function unplaceAllWrites(taskIds: readonly string[]): TaskSectionWrite[] {
  return taskIds.map((taskId) => placeWrite({ taskId }, null));
}

export function unplaceWrite(member: SectionMember): TaskSectionWrite {
  return placeWrite(member, null);
}

export interface SectionManager {
  readonly entry: AgentSectionEntry;
  readonly agent: ListedAgent;
}

export interface DrawnSection {
  readonly section: TaskSection;
  readonly entries: readonly TaskSectionEntry[];
  readonly tasks: readonly TaskSummary[];
  readonly managers: readonly SectionManager[];
}

export interface SectionedTasks {
  readonly sections: readonly DrawnSection[];
  readonly taskIds: ReadonlySet<string>;
  readonly agentIds: ReadonlySet<string>;
}

const NOTHING_SECTIONED: SectionedTasks = {
  sections: [],
  taskIds: new Set(),
  agentIds: new Set(),
};

export function sectionedTasks(
  state: TaskSections,
  workspaceId: string | undefined,
  free: readonly TaskSummary[],
  managers: readonly ListedAgent[] = [],
): SectionedTasks {
  if (workspaceId === undefined) return NOTHING_SECTIONED;
  const byId = new Map(free.map((task) => [task.id, task]));
  const agentsById = new Map(managers.map((agent) => [agent.id, agent]));

  const sections = workspaceSections(state, workspaceId).map((section): DrawnSection => {
    const held = sectionOrder(state, section.id).flatMap((entry) => {
      const task = byId.get(entry.taskId);

      return task === undefined ? [] : [{ entry, task }];
    });

    const kept = inPinOrder(
      state.agentEntries.filter((entry) => entry.sectionId === section.id),
      entryPlace,
    ).flatMap((entry): SectionManager[] => {
      const agent = agentsById.get(entry.agentId);

      return agent === undefined ? [] : [{ entry, agent }];
    });

    return {
      section,
      entries: held.map(({ entry }) => entry),
      tasks: held.map(({ task }) => task),
      managers: kept,
    };
  });

  const taskIds = new Set(sections.flatMap((drawn) => drawn.tasks.map((task) => task.id)));

  const agentIds = new Set(
    sections.flatMap((drawn) => drawn.managers.map(({ agent }) => agent.id)),
  );

  return { sections, taskIds, agentIds };
}

export function sectionWithoutSettled(drawn: DrawnSection): DrawnSection {
  const kept = drawn.tasks.flatMap((task, at) => {
    const entry = drawn.entries[at];

    return entry !== undefined && !taskFinished(task) ? [{ entry, task }] : [];
  });

  return {
    ...drawn,
    entries: kept.map(({ entry }) => entry),
    tasks: kept.map(({ task }) => task),
  };
}
