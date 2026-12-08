import { messageWords } from "@repo/features/agent-parts";
import { TRANSCRIPT_KIND } from "@repo/features/agent-view";
import {
  AGENT_KIND,
  type AgentSummary,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { namedPlainLinks } from "@repo/features/place-chip-model";
import { plainWords } from "@repo/features/plain-words";
import { countWords, TERM } from "@repo/features/words";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import {
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardNote,
  HoverCardRow,
  HoverCardRule,
  Time,
  useMinute,
} from "@repo/ui";
import { type Actor, personActor } from "@repo/ui/actor-model";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { MESSAGE_ROLE } from "@repo/wire";
import type { ReactNode } from "react";
import { ActorGlyph, ActorHead } from "../actor-ref.js";
import { managerChatQuery, transcriptQuery, useHeld } from "../live-reads.js";
import { type Directory, useMemberDirectory } from "../member-directory.js";
import { agentActor, lineSender } from "./agent-model.js";
import { agentOf, UNLISTED, useListedAgent } from "./mentioned-agent-card.js";
import { useMentionedReader } from "./mentioned-place.js";
import { useKnownNames } from "./use-known-names.js";
import { usePlainLinkNames } from "./use-link-standing.js";

const MESSAGE_PLACE_WORDS = {
  IN: "In",
  IN_THREAD: "In a thread in",
} as const;

interface FoundMessage {
  readonly sender: Actor;
  readonly at: number | undefined;
  readonly text: string;
  readonly inThread: boolean;
  readonly replies: number;
}

interface MessageSeat {
  readonly agent: AgentSummary;
  readonly agentName: string;
  readonly directory: Directory;
  readonly readerId: string | undefined;
}

const FOUND = {
  READING: "reading",
  ABSENT: "absent",
} as const;

type Found = FoundMessage | (typeof FOUND)[keyof typeof FOUND];

function personSender(
  seat: MessageSeat,
  who: { readonly userId: string; readonly name: string },
): Actor {
  const { members, former } = seat.directory;

  return personActor(who, members, seat.readerId, former);
}

function chatFound(message: ManagerChatLiveMessage, seat: MessageSeat): FoundMessage {
  const sender =
    message.authorKind === MANAGER_CHAT_AUTHOR.AGENT
      ? agentActor(seat.agent, message.authorName)
      : personSender(seat, { userId: message.authorUserId ?? "", name: message.authorName });

  return {
    sender,
    at: message.createdAt,
    text: message.text,
    inThread: message.threadRoot !== null && !message.broadcast,
    replies: message.thread?.count ?? 0,
  };
}

function transcriptSender(message: AgentTranscriptMessage, seat: MessageSeat): Actor {
  if (message.role !== MESSAGE_ROLE.USER) return agentActor(seat.agent, seat.agentName);
  const { members, former } = seat.directory;
  const said = lineSender(message.sentBy, seat.readerId, members, former);

  if (said !== undefined) return said;
  const userId = message.sentBy?.userId ?? seat.readerId ?? "";

  return personSender(seat, { userId, name: message.sentBy?.name ?? "" });
}

function transcriptFound(message: AgentTranscriptMessage, seat: MessageSeat): FoundMessage {
  return {
    sender: transcriptSender(message, seat),
    at: message.sentAt ?? message.startedAt ?? message.finishedAt,
    text: messageWords(message),
    inThread: false,
    replies: 0,
  };
}

function foundIn<Value>(
  read: HeldRead<Value>,
  find: (value: Value) => FoundMessage | undefined,
): Found {
  if (read.standing === HELD_STANDING.NEVER) return FOUND.READING;
  const value = heldValue(read);

  return (value === undefined ? undefined : find(value)) ?? FOUND.ABSENT;
}

function useFoundMessage(agentId: string, messageId: string, seat: MessageSeat | undefined): Found {
  const manager = seat?.agent.kind === AGENT_KIND.MANAGER;
  const chat = useHeld(managerChatQuery(seat !== undefined && manager ? agentId : undefined));

  const transcript = useHeld(
    transcriptQuery(
      seat !== undefined && !manager ? { kind: TRANSCRIPT_KIND.AGENT, agentId } : undefined,
    ),
  );

  if (seat === undefined) return FOUND.ABSENT;

  if (manager) {
    return foundIn(chat, (held) => {
      const message = held.messages.find(
        (each) => each.id === messageId || each.inboxMessageId === messageId,
      );

      return message === undefined ? undefined : chatFound(message, seat);
    });
  }

  return foundIn(transcript, (held) => {
    const message = held.messages.find((each) => each.id === messageId);

    return message === undefined ? undefined : transcriptFound(message, seat);
  });
}

function MessageCard({
  found,
  agent,
  agentName,
}: {
  found: FoundMessage;
  agent: AgentSummary;
  agentName: string;
}): React.JSX.Element {
  const now = useMinute();
  const links = usePlainLinkNames();
  const excerpt = namedPlainLinks(plainWords(found.text), links);
  const lead = found.inThread ? MESSAGE_PLACE_WORDS.IN_THREAD : MESSAGE_PLACE_WORDS.IN;

  return (
    <HoverCard data-message-card="">
      <ActorHead
        actor={found.sender}
        corner={found.at === undefined ? undefined : <Time at={found.at} now={now} hint={false} />}
      />
      {excerpt === "" ? null : (
        <HoverCardNote>
          <ReplayMask>{excerpt}</ReplayMask>
        </HoverCardNote>
      )}
      <HoverCardRule />
      <HoverCardRow
        look={HOVER_CARD_ROW_LOOK.DETAIL}
        glyph={<ActorGlyph actor={agentActor(agent, agentName)} />}
        label={
          <>
            {lead} <ReplayMask>{agentName}</ReplayMask>
          </>
        }
        end={found.replies === 0 ? undefined : countWords(found.replies, TERM.REPLY)}
      />
    </HoverCard>
  );
}

export function MessageChipCard({
  agentId,
  messageId,
  reading,
  fallback,
}: {
  agentId: string;
  messageId: string;
  reading: ReactNode;
  fallback: ReactNode;
}): ReactNode {
  const listed = useListedAgent(agentId);
  const agent = agentOf(listed);
  const directory = useMemberDirectory();
  const me = useMentionedReader();
  const agentName = useKnownNames().agents.get(agentId) ?? agent?.title ?? "";

  const seat =
    agent === undefined
      ? undefined
      : { agent, agentName, directory, readerId: directory.readerId ?? me };

  const found = useFoundMessage(agentId, messageId, seat);

  if (listed === UNLISTED.READING || found === FOUND.READING) return reading;

  if (agent === undefined || found === FOUND.ABSENT) return fallback;

  return <MessageCard found={found} agent={agent} agentName={agentName} />;
}
