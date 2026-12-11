import { LINK_DESTINATION, readLink } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { MessagePreview } from "@repo/features/message-preview-wire";
import { ACT_KIND } from "@repo/host/acts";
import { MessageQuoteCard, MessageQuoteCardSkeleton } from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE } from "@repo/ui/actor-model";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { askAct } from "../act.js";
import { ACTOR_SIZE, ActorMark, ActorRef } from "../actor-ref.js";
import { usePerson } from "../member-directory.js";
import { QUERY_ROOT } from "../query-keys.js";
import { useAgentFace } from "./use-known-names.js";
import { useOpenLink } from "./use-open-link.js";

const PREVIEW_KEPT_MS = 60_000;

interface LinkedMessage {
  readonly agentId: string;
  readonly messageId: string;
}

function linkedMessageOf(target: string): LinkedMessage | undefined {
  const place = readLink(target)?.place;

  return place?.kind === LINK_DESTINATION.MESSAGE
    ? { agentId: place.agentId, messageId: place.messageId }
    : undefined;
}

export function isMessageLink(target: string): boolean {
  return linkedMessageOf(target) !== undefined;
}

const messagePreviewQuery = (linked: LinkedMessage) =>
  queryOptions({
    queryKey: [QUERY_ROOT.MESSAGE_PREVIEW, linked.agentId, linked.messageId],
    queryFn: () => askAct(ACT_KIND.AGENTS_MESSAGE_PREVIEW, linked),
    staleTime: PREVIEW_KEPT_MS,
    retry: false,
  });

function PersonFace({ userId, name }: { userId: string; name: string }): React.JSX.Element {
  const person = usePerson({ userId, name });

  return <ActorRef actor={person} size={ACTOR_SIZE.CARD} faceOnly />;
}

function AgentFace({ agentId, name }: { agentId: string; name: string }): React.JSX.Element {
  const face = useAgentFace(agentId);

  if (face !== undefined) return <ManagerFace face={face} size={MANAGER_FACE_SIZE.MESSAGE} />;

  return (
    <ActorMark
      actor={{
        kind: ACTOR_KIND.AGENT,
        agentId,
        name,
        provider: undefined,
        state: ACTOR_STATE.REST,
      }}
      size={ACTOR_SIZE.CARD}
    />
  );
}

function AuthorFace({
  agentId,
  preview,
}: {
  agentId: string;
  preview: MessagePreview;
}): React.JSX.Element {
  const { authorKind, authorUserId, authorName } = preview;

  return authorKind === MANAGER_CHAT_AUTHOR.PERSON && authorUserId !== undefined ? (
    <PersonFace userId={authorUserId} name={authorName} />
  ) : (
    <AgentFace agentId={agentId} name={authorName} />
  );
}

function ReadMessageLinkCard({
  linked,
  target,
  words,
}: {
  linked: LinkedMessage;
  target: string;
  words: (text: string) => ReactNode;
}): ReactNode {
  const openLink = useOpenLink();
  const { data, isPending } = useQuery(messagePreviewQuery(linked));

  if (isPending) return <MessageQuoteCardSkeleton />;

  if (data === undefined || !("preview" in data)) return null;
  const { preview } = data;

  return (
    <MessageQuoteCard
      face={<AuthorFace agentId={linked.agentId} preview={preview} />}
      name={preview.authorName}
      at={preview.at}
      source={preview.sourceName}
      words={preview.text}
      onOpen={() => openLink(target)}
    >
      {words(preview.text)}
    </MessageQuoteCard>
  );
}

export function MessageLinkCard({
  target,
  words,
}: {
  target: string;
  words: (text: string) => ReactNode;
}): ReactNode {
  const linked = linkedMessageOf(target);

  if (linked === undefined) return null;

  return <ReadMessageLinkCard linked={linked} target={target} words={words} />;
}
