import {
  agentChipReach,
  CHIP_REACH,
  type ChipReach,
  closedChipNote,
  entityChipReach,
  heldInWorkspace,
  MESSAGE_QUOTE,
  type MessageQuote,
  reachAgentOf,
  workspaceMember,
} from "@repo/features/chip-reach";
import { ENTITY_KIND, type Entity, entityKindName } from "@repo/features/entity-kind";
import { isAgentGone } from "@repo/features/shown-agent-read";
import type { TasksRead } from "@repo/features/tasks-view";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  INLINE_REF_LOOK,
  INLINE_REF_NAME,
  INLINE_REF_TONE,
  InlineRef,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { ReactNode } from "react";
import { heldTaskQuery, shownAgentQuery, useHeld } from "../live-reads.js";
import {
  useAgentPending,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import {
  AGENTS_LISTED,
  selectAgentsListed,
  selectListedTasks,
  selectWorkspaces,
  useAppStateSlice,
} from "../use-app-state.js";
import { LINKED_PREVIEW, useChipPreview } from "./message-preview-read.js";

function useAgentRead(agentId: string | undefined) {
  const row = useTaskListRow(useTaskListCollections().agents, agentId);
  const listing = useAppStateSlice(selectAgentsListed);
  const pending = useAgentPending(agentId);

  const unlisted =
    agentId !== undefined &&
    row === undefined &&
    listing !== undefined &&
    listing !== AGENTS_LISTED.READING &&
    !pending;

  const held = useHeld(shownAgentQuery(unlisted ? agentId : undefined));
  const found = heldValue(held);

  return {
    agent: row ?? found,
    reach: agentChipReach({
      listed: row !== undefined,
      found: found !== undefined,
      gone: held.standing === HELD_STANDING.NEVER_FAILED && isAgentGone(held.cause),
    }),
  };
}

function useAgentReach(agentId: string | undefined): ChipReach {
  const { reach } = useAgentRead(agentId);

  return agentId === undefined ? CHIP_REACH.OPEN : reach;
}

export const AGENT_ABSENCE = {
  ARCHIVED: "archived",
  OTHER_TASK: "other-task",
  UNREACHABLE: "unreachable",
} as const;

export type AgentAbsence = (typeof AGENT_ABSENCE)[keyof typeof AGENT_ABSENCE];

export function useTaskManagerId(taskId: string | undefined): string | undefined {
  const listed = useTaskListRow(useTaskListCollections().tasks, taskId);
  const held = heldValue(useHeld(heldTaskQuery(listed === undefined ? taskId : undefined)));

  if (listed !== undefined) return listed.manager?.agentId;

  return held !== undefined && "task" in held ? held.task.manager?.agentId : undefined;
}

export function useAgentAbsence(
  agentId: string | undefined,
  taskId: string | undefined,
): AgentAbsence | undefined {
  const { agent, reach } = useAgentRead(agentId);
  const managerId = useTaskManagerId(taskId);

  if (reach === CHIP_REACH.CLOSED) return AGENT_ABSENCE.UNREACHABLE;

  if (agent === undefined) return undefined;

  if (agent.archivedAt !== undefined) return AGENT_ABSENCE.ARCHIVED;

  return taskId === undefined || agent.taskId === taskId || agentId === managerId
    ? undefined
    : AGENT_ABSENCE.OTHER_TASK;
}

const QUOTE_OF_PREVIEW = {
  [LINKED_PREVIEW.SHOWN]: MESSAGE_QUOTE.SHOWN,
  [LINKED_PREVIEW.READING]: MESSAGE_QUOTE.READING,
  [LINKED_PREVIEW.REFUSED]: MESSAGE_QUOTE.REFUSED,
} as const satisfies Record<(typeof LINKED_PREVIEW)[keyof typeof LINKED_PREVIEW], MessageQuote>;

const NO_MESSAGE = { agentId: "", messageId: "" } as const;

function useMessageQuote(entity: Entity, asked: boolean): MessageQuote {
  const message = entity.kind === ENTITY_KIND.MESSAGE ? entity : undefined;
  const preview = useChipPreview(message ?? NO_MESSAGE, asked && message !== undefined);

  return QUOTE_OF_PREVIEW[preview.state];
}

const selectWorkspacesRead = (state: AppStateSnapshot): TasksRead | undefined =>
  selectListedTasks(state).workspacesStatus;

function useWorkspaceMember(workspace: string | undefined): boolean | undefined {
  const workspaces = useAppStateSlice(selectWorkspaces);
  const read = useAppStateSlice(selectWorkspacesRead);

  if (workspace === undefined) return true;

  return workspaceMember(workspaces ?? [], read, workspace);
}

export function useChipReach(entity: Entity, workspace: string): ChipReach {
  const held = heldInWorkspace(entity);
  const member = useWorkspaceMember(held ? workspace : undefined);
  const agent = useAgentReach(held ? reachAgentOf(entity) : undefined);
  const asked = entityChipReach(entity, { member, agent, quote: MESSAGE_QUOTE.REFUSED });
  const quote = useMessageQuote(entity, asked !== CHIP_REACH.OPEN);

  return entityChipReach(entity, { member, agent, quote });
}

const LOCK = <GLYPH.PRIVATE_CHANNEL />;

export function ClosedChipCard({ entity }: { entity: Entity }): React.JSX.Element {
  return (
    <HoverCard data-mention-card="">
      <HoverCardHead glyph={LOCK} name={entityKindName(entity.kind)} />
      <HoverCardNote>{closedChipNote(entity.kind)}</HoverCardNote>
    </HoverCard>
  );
}

export function ClosedChip({
  entity,
  state,
  kind,
}: {
  entity: Entity;
  state?: ReactNode;
  kind: string;
}): React.JSX.Element {
  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      tone={INLINE_REF_TONE.QUIET}
      glyph={LOCK}
      label={entityKindName(entity.kind)}
      name={INLINE_REF_NAME.WHOLE}
      state={state}
      card={<ClosedChipCard entity={entity} />}
      data-mention-ref=""
      data-kind={kind}
      data-state={CHIP_REACH.CLOSED}
    />
  );
}
