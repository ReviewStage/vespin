import { type AddressedComment, commentRecipients } from "@repo/features/description-comment-model";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { cn, INLINE_REF_LOOK, InlineRef } from "@repo/ui";
import type { DescriptionCommentsControl } from "@repo/ui/description-comments";
import { GLYPH } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { AGENT_ABSENCE, type AgentAbsence, useAgentAbsence } from "./chip-reach.js";
import { linkChip } from "./mention-chip.js";
import { useMentionDoors } from "./task-mentions.js";

const TO = "To";

const ABSENCE_WORDS = {
  [AGENT_ABSENCE.ARCHIVED]: "Archived, won't get this",
  [AGENT_ABSENCE.OTHER_TASK]: "Not on this task, won't get this",
  [AGENT_ABSENCE.UNREACHABLE]: "Can't be reached, won't get this",
} as const satisfies Record<AgentAbsence, string>;

function ToLine({
  belowThread = false,
  children,
}: {
  belowThread?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-item-gap text-caption-inline text-muted-foreground",
        belowThread && "mt-control-gap",
      )}
      data-comment-to=""
    >
      {TO}
      {children}
    </div>
  );
}

function RecipientAgent({
  agentId,
  taskId,
}: {
  agentId: string;
  taskId: string | undefined;
}): React.JSX.Element {
  const doors = useMentionDoors();
  const agent = useTaskListRow(useTaskListCollections().agents, agentId);
  const absence = useAgentAbsence(agentId, taskId);
  const { workspace } = doors.place;

  const href =
    workspace === "" ? undefined : linkOf({ kind: LINK_DESTINATION.AGENT, agentId }, workspace);

  return (
    <>
      {href === undefined ? (
        <ReplayPrivate>{agent?.title ?? "Agent"}</ReplayPrivate>
      ) : (
        linkChip(href, agent?.title ?? href, doors)
      )}
      {absence === undefined ? null : <span className="text-danger">{ABSENCE_WORDS[absence]}</span>}
    </>
  );
}

export function ToAgents({
  agentIds,
  taskId,
  belowThread = false,
}: {
  agentIds: readonly string[];
  taskId?: string | undefined;
  belowThread?: boolean;
}): React.JSX.Element | null {
  if (agentIds.length === 0) return null;

  return (
    <ToLine belowThread={belowThread}>
      {agentIds.map((agentId) => (
        <RecipientAgent key={agentId} agentId={agentId} taskId={taskId} />
      ))}
    </ToLine>
  );
}

export function CommentsTo({
  control,
  comments,
  belowThread = false,
}: {
  control: DescriptionCommentsControl;
  comments: readonly AddressedComment[];
  belowThread?: boolean;
}): React.JSX.Element | null {
  const { shownBy } = control;
  const shower = useTaskListRow(useTaskListCollections().agents, shownBy);

  return (
    <ToAgents
      agentIds={commentRecipients(shownBy, comments)}
      taskId={control.taskId ?? shower?.taskId ?? undefined}
      belowThread={belowThread}
    />
  );
}

export function ReviewTo({
  control,
  held,
  summary,
}: {
  control: DescriptionCommentsControl;
  held: readonly { readonly words: string; readonly reply?: { readonly threadId: string } }[];
  summary: string;
}): React.JSX.Element {
  return (
    <CommentsTo
      control={control}
      comments={[
        ...held.map(({ words, reply }) => ({
          words,
          thread: control.threads.find((thread) => thread.id === reply?.threadId),
        })),
        { words: summary },
      ]}
    />
  );
}

export function ToGitHub(): React.JSX.Element {
  return (
    <ToLine>
      <InlineRef look={INLINE_REF_LOOK.PILL} glyph={<GLYPH.OPEN_ON_GITHUB />} label="GitHub" />
    </ToLine>
  );
}
