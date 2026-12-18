import {
  ENTITY_KIND,
  ENTITY_WORD,
  type Entity,
  type EntityKind,
  entityKindName,
} from "./entity-kind.js";
import { TASKS_READ, type TasksRead } from "./tasks-view.js";
import { type Workspace, workspaceOfSlug } from "./workspace-wire.js";

export const CHIP_REACH = {
  OPEN: "open",
  READING: "reading",
  CLOSED: "closed",
} as const;

export type ChipReach = (typeof CHIP_REACH)[keyof typeof CHIP_REACH];

export interface AgentReachRead {
  readonly listed: boolean;
  readonly found: boolean;
  readonly gone: boolean;
}

export function agentChipReach({ listed, found, gone }: AgentReachRead): ChipReach {
  if (listed || found) return CHIP_REACH.OPEN;

  return gone ? CHIP_REACH.CLOSED : CHIP_REACH.READING;
}

export const MESSAGE_QUOTE = {
  SHOWN: "shown",
  READING: "reading",
  REFUSED: "refused",
} as const;

export type MessageQuote = (typeof MESSAGE_QUOTE)[keyof typeof MESSAGE_QUOTE];

export function messageChipReach(agent: ChipReach, quote: MessageQuote): ChipReach {
  if (quote === MESSAGE_QUOTE.SHOWN || agent === CHIP_REACH.OPEN) return CHIP_REACH.OPEN;

  return agent === CHIP_REACH.CLOSED && quote === MESSAGE_QUOTE.REFUSED
    ? CHIP_REACH.CLOSED
    : CHIP_REACH.READING;
}

export function workspaceMember(
  workspaces: readonly Pick<Workspace, "id" | "slug" | "formerSlugs">[],
  read: TasksRead | undefined,
  workspace: string,
): boolean | undefined {
  if (workspace === "" || workspaceOfSlug(workspaces, workspace) !== undefined) return true;

  return read === TASKS_READ.READY ? false : undefined;
}

export function workspaceChipReach(member: boolean | undefined): ChipReach {
  if (member === undefined) return CHIP_REACH.READING;

  return member ? CHIP_REACH.OPEN : CHIP_REACH.CLOSED;
}

export function joinedChipReach(...reaches: readonly ChipReach[]): ChipReach {
  if (reaches.includes(CHIP_REACH.CLOSED)) return CHIP_REACH.CLOSED;

  return reaches.includes(CHIP_REACH.READING) ? CHIP_REACH.READING : CHIP_REACH.OPEN;
}

const WORKSPACE_HELD: ReadonlySet<Entity["kind"]> = new Set([
  ENTITY_KIND.PLAN,
  ENTITY_KIND.SECTION,
  ENTITY_KIND.VERSION,
  ENTITY_KIND.COMMENT,
  ENTITY_KIND.PAGE,
  ENTITY_KIND.AGENT,
  ENTITY_KIND.WORKER,
  ENTITY_KIND.APP,
  ENTITY_KIND.CHANGES,
  ENTITY_KIND.PULL_REQUEST_THREAD,
  ENTITY_KIND.MESSAGE,
  ENTITY_KIND.INBOX_ITEM,
  ENTITY_KIND.AUTOMATION,
  ENTITY_KIND.AUTOMATION_RUN,
  ENTITY_KIND.PERSON,
]);

export function heldInWorkspace(entity: Entity): boolean {
  return WORKSPACE_HELD.has(entity.kind);
}

export function reachAgentOf(entity: Entity): string | undefined {
  switch (entity.kind) {
    case ENTITY_KIND.AGENT:
    case ENTITY_KIND.WORKER:
    case ENTITY_KIND.CHANGES:
    case ENTITY_KIND.PULL_REQUEST_THREAD:
    case ENTITY_KIND.MESSAGE:
      return entity.agentId;
    case ENTITY_KIND.PAGE:
    case ENTITY_KIND.INBOX_ITEM:
      return "agentId" in entity ? entity.agentId : undefined;
    default:
      return undefined;
  }
}

export interface EntityReachRead {
  readonly member: boolean | undefined;
  readonly agent: ChipReach;
  readonly quote: MessageQuote;
}

export function entityChipReach(entity: Entity, read: EntityReachRead): ChipReach {
  if (!heldInWorkspace(entity)) return CHIP_REACH.OPEN;
  const reach = joinedChipReach(workspaceChipReach(read.member), read.agent);

  return entity.kind === ENTITY_KIND.MESSAGE ? messageChipReach(reach, read.quote) : reach;
}

export function reachedChipName(
  reach: ChipReach,
  name: string,
  written: string | undefined,
  kind: EntityKind,
): string {
  if (reach === CHIP_REACH.OPEN) return name;

  return reach === CHIP_REACH.READING && name !== written ? name : entityKindName(kind);
}

export function closedChipNote(kind: EntityKind): string {
  return `You can't open this ${ENTITY_WORD[kind]}.`;
}
