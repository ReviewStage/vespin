import type { FromMessage } from "@repo/features/agent-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { threadMessagesOf } from "@repo/features/manager-chat-thread-read";
import { agentName } from "@repo/features/model-label";
import { heldValue } from "@repo/host/held-read";
import { INLINE_REF_LOOK, InlineRef, TIME_LOOK, Time } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { managerChatThreadQuery, useHeld } from "../live-reads.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { useAgentWorkspaceStep } from "./agent-workspace-step.js";
import { useOpenLink } from "./use-open-link.js";

function fromWords(
  message: ManagerChatLiveMessage,
  readerId: string | undefined,
  manager: string,
): string {
  const whose =
    message.authorUserId !== null && message.authorUserId === readerId
      ? "your"
      : `${message.authorName}'s`;

  return `From ${whose} message in ${manager}`;
}

function useFromChatMessage(from: FromMessage): ManagerChatLiveMessage | undefined {
  const read = heldValue(useHeld(managerChatThreadQuery(from.agentId, from.chatId)));

  return threadMessagesOf(read)?.find((message) => message.id === from.chatId);
}

export function FromMessageLine({
  from,
  readerId,
  now,
}: {
  from: FromMessage;
  readerId: string | undefined;
  now: number;
}): ReactNode {
  const openLink = useOpenLink();
  const manager = useTaskListRow(useTaskListCollections().agents, from.agentId);
  const workspace = useAgentWorkspaceStep(from.agentId);
  const message = useFromChatMessage(from);

  if (manager === undefined || workspace === undefined || message === undefined) return null;

  const href = linkOf(
    { kind: LINK_DESTINATION.MESSAGE, agentId: from.agentId, messageId: from.chatId },
    workspace,
  );

  return (
    <span className="actor-line description-byline-from-message">
      <ReplayMask>
        <InlineRef
          look={INLINE_REF_LOOK.WASH}
          glyph={<GLYPH.COMMENT />}
          label={fromWords(message, readerId, agentName(manager))}
          onPress={(event) => {
            event.stopPropagation();
            openLink(href);
          }}
          linkHref={href}
          data-from-message=""
        />
      </ReplayMask>
      {" · "}
      <Time at={message.createdAt} now={now} look={TIME_LOOK.AGO} />
    </span>
  );
}
