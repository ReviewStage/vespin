import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { MEDIA_READ_WORDS } from "@repo/features/media-read-words";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { heldValue } from "@repo/host/held-read";
import { dataUrlMediaType } from "@repo/ui";
import { PICTURE_STATE, usePicture } from "@repo/ui/picture-read";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { toastFailure } from "../act.js";
import { pictureUnread } from "../failure-report.js";
import { descriptionCommentsQuery, useLiveRead } from "../live-reads.js";
import { pictureQuery } from "../picture-query.js";
import { ADDRESS, type Address } from "../places/pressed-address.js";
import { useSteadyDoor } from "../steady-door.js";
import { useAddToDescription } from "./add-to-description.js";
import { AgentPicturesProvider, useAgentPictureDoor } from "./agent-pictures.js";
import { AttachmentViewer } from "./attachment-viewer.js";
import { OpenAddressesHere, type OpenAddressHere } from "./use-open-link.js";

interface AgentPictureComment {
  readonly agentId: string;
  readonly mediaId: string;
  readonly threadId: string;
}

const UNNAMED_PICTURE = "Picture";

function agentPictureCommentOf(address: Address): AgentPictureComment | undefined {
  if (address.kind !== ADDRESS.PLACE) return undefined;
  const { place } = address.link;

  if (place.kind !== LINK_DESTINATION.COMMENT) return undefined;

  if (!("mediaId" in place) || !("agentId" in place)) return undefined;
  const { agentId, mediaId, threadId } = place;

  return { agentId, mediaId, threadId };
}

function PictureCommentViewer({
  comment: { agentId, mediaId, threadId },
  onClose,
}: {
  comment: AgentPictureComment;
  onClose: () => void;
}): ReactNode {
  const door = useAgentPictureDoor(agentId);
  const picture = usePicture(pictureQuery(door.owner, mediaId, door.read), pictureUnread);
  const { held } = useLiveRead(descriptionCommentsQuery({ mediaId }));

  const name = heldValue(held)
    ?.find((thread) => thread.id === threadId)
    ?.quote.trim();

  const addToDescription = useAddToDescription();
  const unread = picture.kind === PICTURE_STATE.MISSING || picture.kind === PICTURE_STATE.FAILED;

  const refuse = useSteadyDoor(() => {
    toastFailure({
      words: MEDIA_READ_WORDS.FILE_FAILED,
      surface: FAILURE_SURFACE.PICTURE_READ,
      cause: FAILURE_CONDITION.UNREAD,
    });
    onClose();
  });

  useEffect(() => {
    if (unread) refuse();
  }, [unread, refuse]);

  if (picture.kind !== PICTURE_STATE.READY) return null;

  return (
    <AgentPicturesProvider value={door}>
      <AttachmentViewer
        files={[
          {
            name: name === undefined || name === "" ? UNNAMED_PICTURE : name,
            mediaType: dataUrlMediaType(picture.url),
            url: picture.url,
            mediaId,
          },
        ]}
        at={0}
        onAt={() => undefined}
        onClose={onClose}
        action={addToDescription}
        withComments
        openingThread={threadId}
        reviews
      />
    </AgentPicturesProvider>
  );
}

export function AddressesOpenHere({
  open,
  ownAgentId,
  children,
}: {
  open: OpenAddressHere;
  ownAgentId?: string | undefined;
  children: ReactNode;
}): ReactNode {
  const [comment, setComment] = useState<AgentPictureComment | undefined>(undefined);

  const openHere = useCallback<OpenAddressHere>(
    (address) => {
      const pressed = agentPictureCommentOf(address);

      if (pressed === undefined || pressed.agentId === ownAgentId) return open(address);
      setComment(pressed);

      return true;
    },
    [open, ownAgentId],
  );

  return (
    <OpenAddressesHere value={openHere}>
      {children}
      {comment === undefined ? null : (
        <PictureCommentViewer
          key={comment.threadId}
          comment={comment}
          onClose={() => setComment(undefined)}
        />
      )}
    </OpenAddressesHere>
  );
}
