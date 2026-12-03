/**
 * inbox-resolved.tsx -- a member's resolve of an ask without an answer, as one line of what happened to its thread: the classic Inbox's own, which a Manager's chat thread and the Inbox feed's cards lay in where an answer would stand.
 */

import type { InboxCloser } from "@repo/features/inbox-list-model";
import { INBOX_EVENT_WORDS } from "@repo/features/inbox-list-model";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { ActorRef, commentAuthor } from "../actor-ref.js";
import { namedCloser, useMemberDirectory, usePerson } from "../member-directory.js";
import { COMMENT, InboxComment } from "./inbox-comment.js";

/**
 * A member's resolve without an answer, drawn as a description comment's
 * "resolved this" is: the resolver's face, their name, "resolved this
 * without an answer", and when; the note the close carried under it
 * (`children`), as a member's message draws its words and files, which the
 * caller draws (`MessageWords`). The classic Inbox's thread
 * stands it among its rows (`place`); a chat's thread and a feed's card
 * stand it alone among their messages.
 */
export function ResolvedComment({
  closer,
  noteId,
  at,
  now,
  place,
  children,
}: {
  closer: InboxCloser | undefined;
  /** The note the close carried, by its id, which a send scrolls to; none where it carried none. */
  noteId: string | undefined;
  at: number | undefined;
  /** What its age counts from; none counts from the window's minute. */
  now?: number | undefined;
  place?: VirtualRowPlace | undefined;
  children?: React.ReactNode;
}): React.JSX.Element {
  const directory = useMemberDirectory();
  const resolver = usePerson(namedCloser(closer, directory));

  return (
    <InboxComment
      place={place}
      kind={COMMENT.CLOSED}
      author={commentAuthor(resolver)}
      nameRef={<ActorRef actor={resolver} nameOnly />}
      said={INBOX_EVENT_WORDS.RESOLVED}
      at={at}
      now={now}
      messageId={noteId}
    >
      {children}
    </InboxComment>
  );
}
