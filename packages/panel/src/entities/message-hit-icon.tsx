import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { InboxLineKind } from "@repo/features/inbox-list-model";
import type { ManagerFace } from "@repo/features/manager-face";
import type { MessageSearchHit } from "@repo/features/message-search-live";
import { MESSAGE_HIT_ICON, messageHitIcon } from "@repo/features/message-search-model";
import type { TaskStatus } from "@repo/features/task-wire";
import { GLYPH } from "@repo/ui/icons";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { inboxLineGlyph } from "../tasks/inbox-item-parts.js";
import { AgentGlyph, ManagerGlyph, PlanGlyph } from "../tasks/tab-look.js";
import { EntityGlyph } from "./entity-glyph.js";

function HitAgentGlyph({
  agentId,
  model,
  face,
}: {
  agentId: string;
  model: string | undefined;
  face: ManagerFace | undefined;
}): React.JSX.Element {
  const agent = useTaskListRow(useTaskListCollections().agents, agentId);

  if (agent !== undefined) return <AgentGlyph agent={agent} />;

  if (face !== undefined) return <ManagerGlyph face={face} status={undefined} />;

  if (model !== undefined) return <AgentGlyph agent={{ model }} />;

  return <EntityGlyph kind={ENTITY_KIND.MESSAGE} />;
}

function HitTaskGlyph({
  taskId,
  status,
}: {
  taskId: string;
  status: TaskStatus | undefined;
}): React.JSX.Element {
  const task = useTaskListRow(useTaskListCollections().tasks, taskId);

  return <PlanGlyph status={task?.status ?? status} />;
}

function hitInboxGlyph(line: InboxLineKind | undefined): React.JSX.Element {
  return (line === undefined ? null : inboxLineGlyph(line)) ?? <GLYPH.THREAD />;
}

export function MessageHitIcon({ hit }: { hit: MessageSearchHit }): React.JSX.Element {
  const icon = messageHitIcon(hit);

  switch (icon.kind) {
    case MESSAGE_HIT_ICON.MANAGER_OR_AGENT:
      return <HitAgentGlyph agentId={icon.agentId} model={icon.model} face={icon.face} />;
    case MESSAGE_HIT_ICON.TASK:
      return <HitTaskGlyph taskId={icon.taskId} status={icon.status} />;
    case MESSAGE_HIT_ICON.INBOX:
      return hitInboxGlyph(icon.line);
    case MESSAGE_HIT_ICON.GENERIC:
      return <EntityGlyph kind={ENTITY_KIND.MESSAGE} />;
  }
}
