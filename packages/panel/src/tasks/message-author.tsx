import type { MessagePreview } from "@repo/features/message-preview-wire";
import { ACTOR_KIND, type Actor, SOMEONE_REASON } from "@repo/ui/actor-model";
import { previewPersonActor, useMemberDirectory } from "../member-directory.js";
import { useActorDoor } from "../person-door.js";
import { useMentionedReader } from "./mentioned-place.js";

type PreviewAuthor = Pick<
  MessagePreview,
  "authorKind" | "authorUserId" | "authorName" | "authorPicture"
>;

const NO_ONE: Actor = { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.UNNAMED, name: "" };

export function usePreviewPerson(preview: PreviewAuthor | undefined): Actor | undefined {
  const directory = useMemberDirectory();
  const me = useMentionedReader();

  return preview === undefined
    ? undefined
    : previewPersonActor(preview, directory, directory.readerId ?? me);
}

export function usePersonDoor(person: Actor | undefined): (() => void) | undefined {
  const door = useActorDoor(person ?? NO_ONE);

  return person === undefined ? undefined : door;
}
