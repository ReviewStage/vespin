import type { ShareDraftPictureFile } from "@repo/features/ios-share-wire";
import { File, Paths } from "expo-file-system";

export const APP_GROUP_FILE = {
  INBOX_WIDGET: "inbox-widget.json",
  SHARE_SNAPSHOT: "share-snapshot.json",
  SHARE_DRAFT: "share-draft.json",
} as const;

type AppGroupFile = (typeof APP_GROUP_FILE)[keyof typeof APP_GROUP_FILE] | ShareDraftPictureFile;

function groupFile(name: AppGroupFile): File | undefined {
  const container = Object.values(Paths.appleSharedContainers)[0];

  return container === undefined ? undefined : new File(container, name);
}

export function appGroupFileUri(name: AppGroupFile): string | undefined {
  const file = groupFile(name);

  return file?.exists === true ? file.uri : undefined;
}

export function writeAppGroupFile(name: AppGroupFile, json: string): void {
  groupFile(name)?.writeSync(json);
}

export function readAppGroupFile(name: AppGroupFile): string | undefined {
  const file = groupFile(name);

  if (file?.exists !== true) return undefined;

  // Note that an extension may remove the file between the check and the read, as the share sheet does before it keeps a new draft, which reads as no file.
  try {
    return file.textSync();
  } catch {
    return undefined;
  }
}

/** Removes the file named, where it stands; whether this call removed it, rather than finding it gone. */
export function removeAppGroupFile(name: AppGroupFile): boolean {
  const file = groupFile(name);

  if (file?.exists !== true) return false;

  // Note that an extension may remove the file between the check and the delete, which leaves it removed as asked, though not by this call.
  try {
    file.delete();

    return true;
  } catch {
    return false;
  }
}
