import type { ReactNode } from "react";
import type { CardMessageWords } from "./chip-cards.js";
import { SentMessageWords } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";

export function cardMessageWords(message: CardMessageWords): ReactNode {
  return message.typed ? (
    <SentMessageWords files={message.files} words={message.text} />
  ) : (
    <TranscriptWords text={message.text} />
  );
}
