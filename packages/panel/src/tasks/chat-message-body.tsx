import type { ShownPicture } from "@repo/features/agent-pictures-model";
import { type MarkedPicture, wordsWithPictures } from "@repo/features/chat-picture-places";
import { keptPictureSchema } from "@repo/features/conversation-picture-wire";
import { readMarkdownLink } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { COMMENT_LINE_REPLY_LEAD, mediaCommentReplyOf } from "@repo/features/transcript-lines";
import { SUBJECT_FIT } from "@repo/ui";
import { Option, Schema } from "effect";
import type { ReactNode } from "react";
import { ChatPictures, KeptFileChips, KeptPictureRow } from "./agent-pictures.js";
import { chatFileChips } from "./chat-file-chips.js";
import { CommentLineHead } from "./line-cards.js";
import { LONE_LINK, loneLinkOf } from "./lone-link.js";
import { LoneLinkCard } from "./lone-link-card.js";
import { QuoteHolderOf } from "./message-preview-read.js";
import { SentMessage, type SentMessageBody } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";

function managerWords(text: string, pictureRows: boolean): ReactNode {
  const words = <TranscriptWords text={text} typed pictureRows={pictureRows} />;
  const link = readMarkdownLink(text);

  if (link === undefined || loneLinkOf(link.target)?.kind !== LONE_LINK.PAGE) return words;

  return <LoneLinkCard target={link.target} words={link.label} fallback={words} />;
}

const keptPictureOf = Schema.decodeUnknownOption(keptPictureSchema);

interface PlacedShown extends ShownPicture, MarkedPicture {}

function shownOf(message: ManagerChatLiveMessage): readonly PlacedShown[] {
  const kept = message.attachments.flatMap((file): PlacedShown[] => {
    if (!("id" in file)) return [];
    const { id, mediaType, width, height, byteCount, at, marks, comparison } = file;

    const picture = keptPictureOf({
      id,
      mediaType,
      width,
      height,
      byteCount,
      ...(marks === undefined ? undefined : { marks }),
      ...(comparison === undefined ? undefined : { comparison }),
    });

    if (Option.isNone(picture)) return [];
    const caption = file.caption ?? "";

    return [{ key: id, picture: picture.value, name: file.name ?? caption, caption, at }];
  });

  return kept.map((each, index) => ({ ...each, key: String(index) }));
}

function lonePageLink(text: string): boolean {
  const link = readMarkdownLink(text);

  return link !== undefined && loneLinkOf(link.target)?.kind === LONE_LINK.PAGE;
}

export function ChatMessageBody({
  agentId,
  message,
  children,
}: {
  agentId: string;
  message: ManagerChatLiveMessage;
  children: (body: SentMessageBody) => ReactNode;
}): ReactNode {
  return (
    <QuoteHolderOf holder={{ agentId, messageId: message.id }}>
      <ChatMessageBodyOf agentId={agentId} message={message}>
        {children}
      </ChatMessageBodyOf>
    </QuoteHolderOf>
  );
}

function ChatMessageBodyOf({
  agentId,
  message,
  children,
}: {
  agentId: string;
  message: ManagerChatLiveMessage;
  children: (body: SentMessageBody) => ReactNode;
}): ReactNode {
  if (message.authorKind !== MANAGER_CHAT_AUTHOR.AGENT) {
    return (
      <SentMessage files={chatFileChips(message)} words={message.text}>
        {children}
      </SentMessage>
    );
  }

  const commentReply = mediaCommentReplyOf(message.text);
  const replyText = commentReply === undefined ? message.text : commentReply.words;
  const shown = shownOf(message);
  const files = chatFileChips(message, shown);

  const replyHead =
    commentReply === undefined ? null : (
      <CommentLineHead
        line={commentReply.line}
        received={false}
        fit={SUBJECT_FIT.OWN}
        lead={COMMENT_LINE_REPLY_LEAD}
        agentId={agentId}
      />
    );

  if (replyText === "" || shown.length === 0 || lonePageLink(replyText)) {
    const prose = replyText === "" ? null : managerWords(replyText, false);

    return children({
      files:
        shown.length === 0 && files.length === 0 ? null : (
          <div data-shown-set="">
            <KeptPictureRow shown={shown} />
            {files.length === 0 ? null : <KeptFileChips files={files} />}
          </div>
        ),
      words:
        replyHead === null ? (
          prose
        ) : (
          <div className="flex min-w-0 flex-col gap-tight-gap">
            {replyHead}
            {prose}
          </div>
        ),
    });
  }

  const placed = wordsWithPictures(replyText, shown);

  const prose = (
    <ChatPictures shown={placed.ordered}>{managerWords(placed.markdown, true)}</ChatPictures>
  );

  return children({
    files:
      files.length === 0 ? null : (
        <div data-shown-set="">
          <KeptFileChips files={files} />
        </div>
      ),
    words:
      replyHead === null ? (
        prose
      ) : (
        <div className="flex min-w-0 flex-col gap-tight-gap">
          {replyHead}
          {prose}
        </div>
      ),
  });
}
