import { ACT_KIND } from "@repo/host/acts";
import { type PictureState, usePicture } from "@repo/ui/picture-read";
import {
  MANAGER_PHOTO_REFUSAL,
  MANAGER_PHOTO_REFUSAL_WORDS,
  type ManagerPhotoBackground,
  type ManagerPhotoRefusal,
  type ManagerPhotoRequest,
  managerPhotoTypeSchema,
} from "@repo/wire/agents";
import { Schema } from "effect";
import { askAct, sendAct } from "./act.js";
import { putStraight } from "./attachment-upload.js";
import { useDrawnDark } from "./drawn-dark.js";
import { pictureUnread } from "./failure-report.js";
import { isHeicFile } from "./picture-files.js";
import { pictureQuery } from "./picture-query.js";

const HEIC_TYPE = "image/heic";

export const PHOTO_NOT_SAVED = "The photo was not saved.";

const isPhotoType = Schema.is(managerPhotoTypeSchema);

export const MANAGER_PHOTO_ACCEPT = managerPhotoTypeSchema.literals.join(",");

export function useManagerPhoto(agentId: string, background: ManagerPhotoBackground): PictureState {
  const id = useDrawnDark() ? background.dark : background.light;

  return usePicture(
    pictureQuery(agentId, id, (owner, pictureId) =>
      askAct(ACT_KIND.AGENTS_PICTURE, { agentId: owner, pictureId, background: true }),
    ),
    pictureUnread,
  );
}

export function managerPhotoRefusal({
  photoRefusal,
}: {
  readonly photoRefusal?: ManagerPhotoRefusal | undefined;
}): string {
  return photoRefusal === undefined ? PHOTO_NOT_SAVED : MANAGER_PHOTO_REFUSAL_WORDS[photoRefusal];
}

export async function stagedManagerPhoto(
  agentId: string,
  file: File,
): Promise<{ readonly photo: ManagerPhotoRequest } | { readonly refusal: string }> {
  const mediaType = isHeicFile(file) ? HEIC_TYPE : file.type;

  const presigned = await sendAct(ACT_KIND.AGENTS_ATTACHMENT_UPLOAD, {
    agentId,
    mediaType,
    byteCount: file.size,
  });

  if ("failure" in presigned) return { refusal: managerPhotoRefusal(presigned) };

  if (!isPhotoType(mediaType)) {
    return { refusal: MANAGER_PHOTO_REFUSAL_WORDS[MANAGER_PHOTO_REFUSAL.TYPE] };
  }

  const landed = await putStraight(presigned.url, presigned.headers, file);

  return landed ? { photo: { upload: presigned.upload, mediaType } } : { refusal: PHOTO_NOT_SAVED };
}
