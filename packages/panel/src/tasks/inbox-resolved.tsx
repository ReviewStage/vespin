import type { InboxCloser } from "@repo/features/inbox-list-model";
import { SETTLED_DID, SETTLED_SAID } from "@repo/features/manager-chat-ask";
import { SettledGlyph } from "@repo/ui";
import type { VirtualRowPlace } from "@repo/ui/virtual-rows";
import { ActorRef, commentAuthor } from "../actor-ref.js";
import { namedCloser, useMemberDirectory, usePerson } from "../member-directory.js";
import { COMMENT, InboxComment } from "./inbox-comment.js";

export function ResolvedComment({
  closer,
  at,
  now,
  place,
}: {
  closer: InboxCloser | undefined;
  at: number | undefined;
  now?: number | undefined;
  place?: VirtualRowPlace | undefined;
}): React.JSX.Element {
  const directory = useMemberDirectory();
  const resolver = usePerson(namedCloser(closer, directory));

  return (
    <InboxComment
      place={place}
      kind={COMMENT.CLOSED}
      author={{
        ...commentAuthor(resolver),
        face: <SettledGlyph settled={SETTLED_SAID.RESOLVED} />,
      }}
      nameRef={<ActorRef actor={resolver} nameOnly />}
      said={SETTLED_DID[SETTLED_SAID.RESOLVED]}
      at={at}
      now={now}
    />
  );
}
