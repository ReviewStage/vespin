import type { UploadedAttachment } from "@repo/features/agent-wire";
import {
  PICTURE_STATE,
  type PictureAnswer,
  type PictureRead,
  type PictureState,
  pictureStateOf,
  readPicture,
} from "@repo/ui/picture-read";
import { type QueryClient, queryOptions, skipToken } from "@tanstack/react-query";
import { forgetUploadPreviews } from "./attachment-upload.js";
import { QUERY_ROOT } from "./query-keys.js";

const heldUploads = new Map<string, Map<string, UploadedAttachment>>();

export type PictureReader = (owner: string, id: string) => Promise<PictureAnswer>;

export function pictureQuery(owner: string, id: string, read?: PictureReader) {
  return queryOptions({
    queryKey: [QUERY_ROOT.PICTURE, owner, id],
    queryFn: read === undefined ? skipToken : () => readPicture(read(owner, id)),
    staleTime: Infinity,
    retry: false,
  });
}

export function nestedPictureQuery(
  owner: readonly string[],
  id: string,
  read: (id: string) => Promise<PictureAnswer>,
) {
  return queryOptions({
    queryKey: [QUERY_ROOT.PICTURE, ...owner, id],
    queryFn: () => readPicture(read(id)),
    staleTime: Infinity,
    retry: false,
  });
}

export function pictureNow(client: QueryClient, owner: string, id: string): PictureState {
  return pictureStateOf(client.getQueryData(pictureQuery(owner, id).queryKey));
}

export function keepPictureRead(client: QueryClient, owner: string, id: string, url: string): void {
  const read: PictureRead = { kind: PICTURE_STATE.READY, url };
  client.setQueryData(pictureQuery(owner, id).queryKey, read);
}

export function keepHeldUpload(owner: string, id: string, upload: UploadedAttachment): void {
  const owned = heldUploads.get(owner) ?? new Map<string, UploadedAttachment>();
  owned.set(id, upload);
  heldUploads.set(owner, owned);
}

export function heldUploadNow(owner: string, id: string): UploadedAttachment | undefined {
  return heldUploads.get(owner)?.get(id);
}

export function forgetPictures(client: QueryClient): Promise<void> {
  heldUploads.clear();
  forgetUploadPreviews();

  return client.resetQueries({ queryKey: [QUERY_ROOT.PICTURE] });
}
