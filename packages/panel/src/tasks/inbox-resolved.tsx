import type { InboxCloser } from "@repo/features/inbox-list-model";
import { INBOX_EVENT_WORDS } from "@repo/features/inbox-list-model";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { ActorRef, commentAuthor } from "../actor-ref.js";
import { namedCloser, useMemberDirectory, usePerson } from "../member-directory.js";
import { COMMENT, InboxComment } from "./inbox-comment.js";

export function ResolvedComment({
  closer,
  noteId,
  at,
  now,
  place,
  children,
}: {
  closer: InboxCloser | undefined;
  noteId: string | undefined;
  at: number | undefined;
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
