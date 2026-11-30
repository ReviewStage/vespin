/**
 * feed-message.tsx -- one message of a thread in an Inbox feed card, whatever the thread: its writer's face and name, naming them as the Inbox's own thread does, when it was sent, its words, what stands under them, and the actions it offers.
 *
 * A task agent's Inbox thread and a Manager's chat thread stand side by side
 * in the feed (`inbox-feed.tsx`), so each of their messages is drawn here,
 * the two differing in what they hand it alone. The writer is named as the
 * Inbox's thread names them (`inbox-pane.tsx`): the agent by its name, which
 * hangs its card, a Manager's its Manager's card, and opens it; a member by
 * their name, which hangs their card and opens their page (`ActorRef`). The
 * agent's face is its Manager's where it is one, else its glyph; a member's,
 * their picture. Its actions are a chat message's bar and menu
 * (`useMessageActions`), each where the message takes it.
 */

import { ENTITY_KIND } from "@repo/features/entity-kind";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { CatalogModel } from "@repo/features/models-wire";
import { ChannelMessage, GlyphSlot, TIME_LOOK, Time } from "@repo/ui";
import { ICON_SIZE } from "@repo/ui/icons";
import { MANAGER_FACE_SIZE, ManagerFace } from "@repo/ui/manager-face";
import type { ReactNode } from "react";
import { ACTOR_SIZE, ActorRef } from "../actor-ref.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { usePerson } from "../member-directory.js";
import { AgentActorRef, type AgentSubject } from "./agent-ref.js";
import type { ChatMessageActions } from "./chat-message-actions.js";

/** Who wrote a feed card's message. */
export const FEED_WRITER = {
  AGENT: "agent",
  PERSON: "person",
} as const;

/** A feed card's message's writer: the thread's agent, or a member. */
export type FeedWriter =
  | {
      readonly kind: typeof FEED_WRITER.AGENT;
      /** The agent as the task list carries it, whose name hangs its card; none before it is listed, its name standing alone. */
      readonly subject: AgentSubject | undefined;
      /** What it is called while it is not listed. */
      readonly name: string;
      /** Its Manager's face, where it is one, which stands in its glyph's place. */
      readonly face: ManagerFaceValue | undefined;
      readonly models: readonly CatalogModel[] | undefined;
      /** Opens its page. */
      readonly onOpen: () => void;
    }
  | {
      readonly kind: typeof FEED_WRITER.PERSON;
      /** The member as the wire names them; none where it names nobody. */
      readonly who: { readonly userId: string; readonly name: string } | undefined;
    };

/** A writer's face and name, each as its row draws it. */
interface WriterParts {
  readonly avatar: ReactNode;
  readonly name: ReactNode;
}

/** The agent's face on its message: its Manager's, else its glyph. */
function AgentFace({ face }: { face: ManagerFaceValue | undefined }): React.JSX.Element {
  return face === undefined ? (
    <GlyphSlot size={ICON_SIZE.LARGE}>
      <EntityGlyph kind={ENTITY_KIND.AGENT} />
    </GlyphSlot>
  ) : (
    <ManagerFace face={face} size={MANAGER_FACE_SIZE.MESSAGE} />
  );
}

/** A member's face and name, read against the workspace's members, each hanging their card and opening their page. */
function usePersonParts(
  who: { readonly userId: string; readonly name: string } | undefined,
): WriterParts {
  const person = usePerson(who);

  return {
    avatar: <ActorRef actor={person} size={ACTOR_SIZE.CARD} faceOnly />,
    name: <ActorRef actor={person} nameOnly byName />,
  };
}

/** A writer's face and name, as the Inbox's thread draws them. */
function useWriterParts(writer: FeedWriter): WriterParts {
  const person = usePersonParts(writer.kind === FEED_WRITER.PERSON ? writer.who : undefined);

  if (writer.kind === FEED_WRITER.PERSON) return person;
  const { subject, models, onOpen } = writer;

  return {
    avatar: <AgentFace face={writer.face} />,
    name:
      subject === undefined ? (
        writer.name
      ) : (
        <AgentActorRef subject={subject} models={models} onOpen={onOpen} nameOnly />
      ),
  };
}

/**
 * One message of a feed card's thread: `writer` named over its words
 * (`children`) with `at` beside, `under` under them, and its `actions`'
 * bar over its corner and menu beside it.
 */
export function FeedMessage({
  messageId,
  writer,
  at,
  edited = false,
  actions,
  under,
  children,
}: {
  messageId: string;
  writer: FeedWriter;
  /** When it was sent. */
  at: number;
  /** Whether its words were edited since it was sent. */
  edited?: boolean | undefined;
  actions: ChatMessageActions;
  under?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const { avatar, name } = useWriterParts(writer);

  return (
    <>
      <ChannelMessage
        messageId={messageId}
        avatar={avatar}
        name={name}
        at={<Time at={at} look={TIME_LOOK.DAY} />}
        actions={actions.bar}
        contextMenu={actions.contextMenu}
        held={actions.held}
        under={under}
        edited={edited}
      >
        {children}
      </ChannelMessage>
      {actions.menu}
    </>
  );
}
