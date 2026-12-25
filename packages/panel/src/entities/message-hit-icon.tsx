import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { InboxLineKind } from "@repo/features/inbox-list-model";
import type { ManagerFace } from "@repo/features/manager-face";
import type { MessageSearchHit } from "@repo/features/message-search-live";
import {
  MESSAGE_HIT_AUTHOR,
  MESSAGE_HIT_ICON,
  messageHitAuthor,
  messageHitIcon,
  messageHitWhere,
  messageHitWho,
} from "@repo/features/message-search-model";
import type { TaskStatus } from "@repo/features/task-wire";
import { GLYPH } from "@repo/ui/icons";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { usePerson } from "../member-directory.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { inboxLineGlyph } from "../tasks/inbox-item-parts.js";
import { AgentGlyph, ManagerGlyph, PlanGlyph } from "../tasks/tab-look.js";
import { EntityGlyph } from "./entity-glyph.js";

export function MessageSearchAgentGlyph({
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

  return <EntityGlyph kind={ENTITY_KIND.AGENT} />;
}

function HitPersonMark({
  userId,
  name,
}: {
  userId: string | undefined;
  name: string | undefined;
}): React.JSX.Element {
  const person = usePerson(userId === undefined ? undefined : { userId, name: name ?? "" });

  return <ActorMark actor={person} size={ACTOR_SIZE.INLINE} />;
}

export function MessageHitTaskGlyph({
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
      return <MessageSearchAgentGlyph agentId={icon.agentId} model={icon.model} face={icon.face} />;
    case MESSAGE_HIT_ICON.TASK:
      return <MessageHitTaskGlyph taskId={icon.taskId} status={icon.status} />;
    case MESSAGE_HIT_ICON.INBOX:
      return hitInboxGlyph(icon.line);
    case MESSAGE_HIT_ICON.GENERIC:
      return <EntityGlyph kind={ENTITY_KIND.MESSAGE} />;
  }
}

export function MessageHitAuthorIcon({ hit }: { hit: MessageSearchHit }): React.JSX.Element {
  const author = messageHitAuthor(hit);

  if (author === undefined) return <MessageHitIcon hit={hit} />;

  switch (author.kind) {
    case MESSAGE_HIT_AUTHOR.PERSON:
      return <HitPersonMark userId={author.userId} name={author.name} />;
    case MESSAGE_HIT_AUTHOR.AGENT:
      return (
        <MessageSearchAgentGlyph agentId={author.agentId} model={author.model} face={author.face} />
      );
  }
}

export function MessageHitTitle({
  hit,
  workspaceName,
}: {
  hit: MessageSearchHit;
  workspaceName: string | undefined;
}): React.JSX.Element {
  const where = messageHitWhere(hit, workspaceName);

  return (
    <>
      {messageHitWho(hit)}
      {where === undefined ? null : (
        <span className="font-normal text-muted-foreground"> · {where}</span>
      )}
    </>
  );
}
