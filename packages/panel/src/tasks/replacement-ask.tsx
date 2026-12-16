import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import type { ChatAskReplacement } from "@repo/features/manager-chat-ask";
import { CaptionChips } from "@repo/ui";
import { CornerDownRightIcon } from "@repo/ui/icons";
import { ReplayPrivate, ReplayUnmask } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { linkChip } from "./mention-chip.js";
import { useMentionDoors } from "./task-mentions.js";
import { useWorkspaceStepOf } from "./workspace-step.js";

const REPLACED_BY_WORDS = "Replaced by";

export function ReplacementAsk({
  replacement,
}: {
  replacement: ChatAskReplacement | undefined;
}): ReactNode {
  const agentId = replacement?.agentId;
  const workspaceId = useTaskListRow(useTaskListCollections().agents, agentId)?.workspaceId;
  const stepOf = useWorkspaceStepOf();
  const doors = useMentionDoors();

  const workspace = workspaceId === undefined ? undefined : stepOf(workspaceId);

  if (replacement === undefined || workspace === undefined) return null;

  const href = linkOf(
    { kind: LINK_DESTINATION.MESSAGE, agentId: replacement.agentId, messageId: replacement.key },
    workspace,
  );

  const chip = linkChip(href, replacement.title, doors);

  if (chip === undefined) return null;

  return (
    <CaptionChips
      glyph={<CornerDownRightIcon />}
      lead={<ReplayUnmask>{REPLACED_BY_WORDS}</ReplayUnmask>}
      data-replacement-ask=""
    >
      <ReplayPrivate>{chip}</ReplayPrivate>
    </CaptionChips>
  );
}
