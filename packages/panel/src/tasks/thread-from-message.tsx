import type { FromMessage } from "@repo/features/agent-wire";
import { markersAsNames } from "@repo/features/file-marker";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { clippedWords } from "@repo/features/markdown-plain-text";
import { plainWords } from "@repo/features/plain-words";
import { heldValue } from "@repo/host/held-read";
import { CAPTION_CHIPS_PLACE, CaptionChips } from "@repo/ui";
import { CornerUpLeftIcon } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { managerChatQuery, managerChatThreadQuery, useHeld } from "../live-reads.js";
import { useTaskListCollections, useTaskListRow } from "../task-list-collections.js";
import { chatFileChips } from "./chat-file-chips.js";
import {
  chatMessageAnswerSummary,
  chatMessageAttachmentMarkers,
  chatMessageAttachmentNames,
} from "./chat-message-summary.js";
import { drawnLinkChip } from "./mention-chip.js";
import { SentMessageWords } from "./skill-chip.js";
import { useMentionDoors } from "./task-mentions.js";
import { useWorkspaceStepOf } from "./workspace-step.js";

const FROM_LEAD_WORDS = "From your message";

const SNIPPET_CHARS = 50;

interface ResolvedChatMessage {
  readonly message: ManagerChatLiveMessage;
  readonly asks: readonly InboxItem[] | undefined;
}

export function useChatMessage(from: FromMessage): ResolvedChatMessage | undefined {
  const inThread = from.threadRoot !== undefined;
  const chat = heldValue(useHeld(managerChatQuery(inThread ? undefined : from.agentId)));
  const thread = heldValue(useHeld(managerChatThreadQuery(from.agentId, from.threadRoot)));
  const page = inThread ? thread : chat;

  const message =
    page?.messages.find((each) => each.id === from.chatId) ??
    (inThread && thread?.root?.id === from.chatId ? thread.root : undefined);

  return message === undefined ? undefined : { message, asks: page?.asks };
}

function isWrittenBy(message: ManagerChatLiveMessage, readerId: string | undefined): boolean {
  return (
    readerId !== undefined &&
    message.authorKind === MANAGER_CHAT_AUTHOR.PERSON &&
    message.authorUserId === readerId
  );
}

function FromOwnMessage({
  from,
  readerId,
}: {
  from: FromMessage;
  readerId: string | undefined;
}): ReactNode {
  const resolved = useChatMessage(from);
  const message = resolved?.message;
  const workspaceId = useTaskListRow(useTaskListCollections().agents, from.agentId)?.workspaceId;
  const stepOf = useWorkspaceStepOf();
  const workspace = workspaceId === undefined ? undefined : stepOf(workspaceId);
  const doors = useMentionDoors();

  const own =
    from.requesterUserId !== undefined || (message !== undefined && isWrittenBy(message, readerId));

  if (!own || workspace === undefined) return null;

  const href = linkOf(
    { kind: LINK_DESTINATION.MESSAGE, agentId: from.agentId, messageId: from.chatId },
    workspace,
  );

  const files = message === undefined ? [] : chatFileChips(message);
  const hasText = message !== undefined && message.text.trim() !== "";

  const answer =
    message === undefined || hasText
      ? undefined
      : chatMessageAnswerSummary(message, resolved?.asks);

  const words =
    message === undefined
      ? href
      : hasText
        ? clippedWords(plainWords(markersAsNames(message.text)), SNIPPET_CHARS)
        : answer !== undefined
          ? clippedWords(answer, SNIPPET_CHARS)
          : files.length > 0
            ? clippedWords(chatMessageAttachmentNames(files), SNIPPET_CHARS)
            : href;

  const drawn =
    message === undefined ? undefined : hasText ? (
      <SentMessageWords
        agentId={from.agentId}
        files={files}
        words={message.text}
        clip={SNIPPET_CHARS}
      />
    ) : answer !== undefined || files.length === 0 ? undefined : (
      <SentMessageWords
        agentId={from.agentId}
        files={files}
        words={chatMessageAttachmentMarkers(files)}
        clip={SNIPPET_CHARS}
      />
    );

  const chip = drawnLinkChip(href, words, drawn, doors, from.threadRoot);

  if (chip === undefined) return null;

  return (
    <CaptionChips
      place={CAPTION_CHIPS_PLACE.HEADS_THREAD}
      glyph={<CornerUpLeftIcon />}
      lead={<ReplayUnmask>{FROM_LEAD_WORDS}</ReplayUnmask>}
      data-thread-from-message=""
    >
      {chip}
    </CaptionChips>
  );
}

export function ThreadFromMessage({
  from,
  readerId,
}: {
  from: FromMessage | undefined;
  readerId: string | undefined;
}): ReactNode {
  if (from === undefined) return null;

  if (from.requesterUserId !== undefined && from.requesterUserId !== readerId) return null;

  return <FromOwnMessage from={from} readerId={readerId} />;
}
