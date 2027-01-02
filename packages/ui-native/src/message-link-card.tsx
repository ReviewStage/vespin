import { ENTITY_KIND, type Entity } from "@repo/features/entity-kind";
import { readLink } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { messageCardLink, messageCardSource } from "@repo/features/message-card-model";
import {
  type LinkedMessageKey,
  linkedMessageOf,
  type MessagePreview,
} from "@repo/features/message-preview-wire";
import { ORIGIN_WORDS } from "@repo/features/origin-trail-model";
import type { ReactNode } from "react";
import { View } from "react-native";
import { CHIP_MARK } from "./chip-mark-model.js";
import { useChipMark } from "./chip-marks-held.js";
import { PlaceLinkChip } from "./entity-link-chip.js";
import { LINKED_MESSAGE, useLinkedMessage } from "./linked-messages.js";
import { MessageQuoteCard, MessageQuoteCardSkeleton } from "./message-quote-card.js";
import { AgentFace, NativeAvatar } from "./message-row.js";
import { MARK_SIZE } from "./tokens/space.js";

const READING_HEARD = "Loading the linked message";

function quoteAuthor(linked: LinkedMessageKey, preview: MessagePreview): Entity | undefined {
  if (preview.authorKind !== MANAGER_CHAT_AUTHOR.PERSON)
    return { kind: ENTITY_KIND.AGENT, agentId: preview.authorAgentId ?? linked.agentId };

  return preview.authorUserId === undefined
    ? undefined
    : { kind: ENTITY_KIND.PERSON, userId: preview.authorUserId };
}

function QuoteFace({
  linked,
  preview,
}: {
  readonly linked: LinkedMessageKey;
  readonly preview: MessagePreview;
}) {
  const { authorName, authorPicture, authorUserId } = preview;
  const mark = useChipMark(quoteAuthor(linked, preview));

  if (preview.authorKind === MANAGER_CHAT_AUTHOR.PERSON) {
    return (
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <NativeAvatar
          name={authorName}
          picture={(mark?.kind === CHIP_MARK.FACE ? mark.picture : undefined) ?? authorPicture}
          id={authorUserId ?? authorName}
          size={MARK_SIZE.AVATAR}
        />
      </View>
    );
  }

  return (
    <AgentFace
      face={mark?.kind === CHIP_MARK.MANAGER ? mark.face : undefined}
      harness={mark?.kind === CHIP_MARK.HARNESS ? mark.harness : undefined}
      size={MARK_SIZE.AVATAR}
    />
  );
}

function quotedWords({ text, pictures = [] }: MessagePreview): string {
  return text.trim() === "" ? pictures.map(({ name }) => name).join(", ") : text;
}

interface MessageLinkCardProps {
  readonly target: string;
  readonly quoteHolder: LinkedMessageKey;
  readonly gapAbove: number;
  readonly fallback: ReactNode;
  readonly drawWords: (words: string) => ReactNode;
  readonly onOpenLink: (address: string) => void;
}

function LinkedQuote({
  linked,
  target,
  quoteHolder,
  gapAbove,
  fallback,
  drawWords,
  onOpenLink,
}: MessageLinkCardProps & { readonly linked: LinkedMessageKey }) {
  const read = useLinkedMessage(linked, quoteHolder);

  if (read.state === LINKED_MESSAGE.REFUSED) return fallback;

  if (read.state === LINKED_MESSAGE.READING) {
    return (
      <View style={{ marginTop: gapAbove }}>
        <MessageQuoteCardSkeleton heard={READING_HEARD} />
      </View>
    );
  }

  const { preview } = read;
  const source = messageCardSource(linked, preview);
  const workspace = readLink(target)?.workspace;
  const words = quotedWords(preview);

  return (
    <View style={{ marginTop: gapAbove }}>
      <MessageQuoteCard
        face={<QuoteFace linked={linked} preview={preview} />}
        name={preview.authorName}
        at={preview.at}
        sourceWords={source.words}
        source={
          source.chip === undefined || workspace === undefined ? null : (
            <PlaceLinkChip
              place={source.chip.place}
              workspace={workspace}
              fallback={source.chip.label}
              onOpenLink={onOpenLink}
            />
          )
        }
        words={words}
        openHint={ORIGIN_WORDS.OPEN_MESSAGE}
        onOpen={() => onOpenLink(messageCardLink(target, linked, preview))}
      >
        {drawWords(words)}
      </MessageQuoteCard>
    </View>
  );
}

export function MessageLinkCard(props: MessageLinkCardProps) {
  const linked = linkedMessageOf(props.target);

  return linked === undefined ? props.fallback : <LinkedQuote {...props} linked={linked} />;
}
