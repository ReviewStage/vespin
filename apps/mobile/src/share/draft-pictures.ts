import { SHARE_DRAFT_PICTURE_FILES } from "@repo/features/ios-share-wire";
import { Array as Arr } from "effect";
import { appGroupFileUri } from "../app-group.js";

export function draftPictures(param: string | undefined): readonly string[] | undefined {
  if (param === undefined) return undefined;
  let read: unknown;

  try {
    read = JSON.parse(param);
  } catch {
    return undefined;
  }

  if (!Arr.isArray(read)) return undefined;

  return draftPictureUris(read);
}

export function draftPictureUris(names: readonly unknown[]): readonly string[] {
  return SHARE_DRAFT_PICTURE_FILES.filter((name) => names.includes(name)).flatMap(
    (name) => appGroupFileUri(name) ?? [],
  );
}
