import { SHARE_DRAFT_PICTURE_FILES } from "@repo/features/ios-share-wire";
import { appGroupFileUri } from "../app-group.js";

export function draftPictures(param: string | undefined): readonly string[] | undefined {
  if (param === undefined) return undefined;
  let read: unknown;

  try {
    read = JSON.parse(param);
  } catch {
    return undefined;
  }

  if (!Array.isArray(read)) return undefined;

  return SHARE_DRAFT_PICTURE_FILES.filter((name) => read.includes(name)).flatMap(
    (name) => appGroupFileUri(name) ?? [],
  );
}
