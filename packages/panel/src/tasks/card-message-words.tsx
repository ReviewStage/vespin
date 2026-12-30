import type { ReactNode } from "react";
import type { CardMessageWords } from "./chip-cards-place.js";
import { QuoteHolder } from "./message-preview-read.js";
import { SentMessageWords } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";

export function cardMessageWords(message: CardMessageWords): ReactNode {
  return message.typed ? (
    <SentMessageWords
      agentId={message.agentId}
      messageId={message.messageId}
      itemId={message.itemId}
      files={message.files}
      words={message.text}
    />
  ) : (
    <QuoteHolder value={{ agentId: message.agentId, messageId: message.messageId }}>
      <TranscriptWords text={message.text} typed />
    </QuoteHolder>
  );
}
