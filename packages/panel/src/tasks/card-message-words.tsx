import type { ReactNode } from "react";
import type { CardMessageWords } from "./chip-cards-place.js";
import { SentMessageWords } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";

export function cardMessageWords(message: CardMessageWords): ReactNode {
  return message.typed ? (
    <SentMessageWords
      agentId={message.agentId}
      itemId={message.itemId}
      files={message.files}
      words={message.text}
    />
  ) : (
    <TranscriptWords text={message.text} typed />
  );
}
