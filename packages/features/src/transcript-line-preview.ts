import { cutText, MESSAGE_ROLE } from "@repo/wire";
import type { AgentTranscriptMessage } from "./agent-wire.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";
import {
  MESSAGE_PREVIEW_BOUNDS,
  MESSAGE_PREVIEW_SOURCE,
  type MessagePreview,
} from "./message-preview-wire.js";
import { linePicturesOf, mayForwardLine, shownLineWords, slackLineOf } from "./transcript-lines.js";

type LineAuthor = Pick<
  MessagePreview,
  "authorKind" | "authorName" | "authorUserId" | "authorAgentId" | "authorPicture"
>;

function lineAuthorOf(agent: string, line: AgentTranscriptMessage): LineAuthor {
  const { sentBy } = line;

  if (line.role !== MESSAGE_ROLE.USER || sentBy === undefined) {
    return { authorKind: MANAGER_CHAT_AUTHOR.AGENT, authorName: agent };
  }

  if (sentBy.agent === true) {
    return {
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorName: sentBy.name,
      ...(sentBy.agentId === undefined ? undefined : { authorAgentId: sentBy.agentId }),
    };
  }

  const picture = slackLineOf(line)?.by_avatar;

  return {
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorName: sentBy.name,
    ...(sentBy.userId === undefined ? undefined : { authorUserId: sentBy.userId }),
    ...(picture === undefined ? undefined : { authorPicture: picture }),
  };
}

export function transcriptLinePreview(
  agent: string,
  line: AgentTranscriptMessage,
  at: number,
): MessagePreview | undefined {
  if (!mayForwardLine(line)) return undefined;
  const words = shownLineWords(line);
  const text = cutText(words, MESSAGE_PREVIEW_BOUNDS.MAX_TEXT_CHARS);
  const pictures = linePicturesOf(line);

  return {
    ...lineAuthorOf(agent, line),
    at,
    sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
    sourceName: agent,
    agentName: agent,
    text,
    ...(text.length < words.length ? { cut: true } : undefined),
    ...(pictures.length === 0 ? undefined : { pictures }),
  };
}
