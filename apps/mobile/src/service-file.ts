import { mediaTypeOf, PLAYED_EXTENSION } from "@repo/features/conversation-picture-wire";
import {
  PICTURE_OWNER,
  type PictureSourceParams,
  type PictureSourceView,
} from "@repo/features/picture-source-wire";
import { TASK_CALL_FAILURE } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { downloadAsync } from "expo-file-system/legacy";
import type { useHostActs } from "./host/host-provider.js";

const FILES_FOLDER = "service-files";

const PARTIAL_PREFIX = ".partial-";

const PATH_PARTS = /[/\\:]/gu;

const UNNAMED = "file";

const COMMENT_FILES_FOLDER = "comment-file";

const DATA_ADDRESS = /^data:([^;,]+);base64,/u;

const OK = 200;

const NOT_FOUND = 404;

const REFUSED = 401;

const FILE_UNREAD = "The file could not be downloaded.";

class FileUnread extends Error {
  constructor() {
    super(FILE_UNREAD);
  }
}

export class FileGone extends FileUnread {}

export interface ServiceFile {
  readonly uri: string;
  readonly contentType: string;
  readonly bytes: number;
}

const readsUnderWay = new Map<string, Promise<ServiceFile>>();

function folderOf(picture: PictureSourceParams): Directory {
  switch (picture.owner) {
    case PICTURE_OWNER.AGENT:
    case PICTURE_OWNER.AGENT_BACKGROUND:
      return new Directory(
        Paths.cache,
        FILES_FOLDER,
        picture.owner,
        picture.agentId,
        picture.pictureId,
      );
    case PICTURE_OWNER.INBOX:
      return new Directory(
        Paths.cache,
        FILES_FOLDER,
        picture.owner,
        picture.itemId,
        picture.attachmentId,
      );
    case PICTURE_OWNER.TASK:
      return new Directory(
        Paths.cache,
        FILES_FOLDER,
        picture.owner,
        picture.taskId,
        picture.attachmentId,
      );
  }
}

function nameOf(contentType: string, name: string | undefined): string {
  const played = PLAYED_EXTENSION.get(contentType);

  if (played !== undefined) return `media.${played}`;

  return name?.replace(PATH_PARTS, "_").trim() || UNNAMED;
}

function keptIn(folder: Directory): File | undefined {
  if (!folder.exists) return undefined;

  return folder
    .list()
    .find((each): each is File => each instanceof File && !each.name.startsWith(PARTIAL_PREFIX));
}

function servedType(headers: Readonly<Record<string, string>>): string | undefined {
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === "content-type");

  return mediaTypeOf(entry?.[1]);
}

async function writtenBytes(
  folder: Directory,
  contentType: string,
  base64: string,
  name: string | undefined,
): Promise<File> {
  const file = new File(folder, nameOf(contentType, name));
  await file.write(base64, { encoding: "base64" });

  return file;
}

async function writtenFromData(
  folder: Directory,
  address: string,
  name: string | undefined,
): Promise<File> {
  const data = DATA_ADDRESS.exec(address);

  if (data?.[1] === undefined) throw new FileUnread();

  return writtenBytes(folder, data[1], address.slice(data[0].length), name);
}

async function downloaded(view: Exclude<PictureSourceView, { failure: unknown }>, partial: File) {
  const answer = await downloadAsync(view.uri, partial.uri, { headers: { ...view.headers } }).catch(
    () => {
      throw new FileUnread();
    },
  );

  if (answer.status === REFUSED) return undefined;

  if (answer.status === NOT_FOUND) throw new FileGone();

  const type = servedType(answer.headers);

  if (answer.status !== OK || type === undefined) throw new FileUnread();

  return type;
}

async function sourceOf(
  acts: ReturnType<typeof useHostActs>,
  picture: PictureSourceParams,
  renew: boolean,
) {
  const view = await acts[ACT_KIND.ACCOUNT_PICTURE_SOURCE]({
    ...picture,
    ...(renew ? { renew: true } : undefined),
  });

  if ("failure" in view) throw new FileUnread();

  return view;
}

export function serviceFile(
  acts: ReturnType<typeof useHostActs>,
  picture: PictureSourceParams,
  name?: string,
): Promise<ServiceFile> {
  const folder = folderOf(picture);
  const reading = readsUnderWay.get(folder.uri);

  if (reading !== undefined) return reading;

  const read = readServiceFile(acts, picture, folder, name).finally(() =>
    readsUnderWay.delete(folder.uri),
  );

  readsUnderWay.set(folder.uri, read);

  return read;
}

async function readServiceFile(
  acts: ReturnType<typeof useHostActs>,
  picture: PictureSourceParams,
  folder: Directory,
  name: string | undefined,
): Promise<ServiceFile> {
  const kept = keptIn(folder);

  if (kept !== undefined) return { uri: kept.uri, contentType: kept.type, bytes: kept.size };
  folder.create({ intermediates: true, idempotent: true });
  const partialName = `${PARTIAL_PREFIX}${randomUUID()}`;
  const partial = new File(folder, partialName);

  try {
    let view = await sourceOf(acts, picture, false);

    if (view.uri.startsWith("data:")) {
      const file = await writtenFromData(folder, view.uri, name);

      return { uri: file.uri, contentType: file.type, bytes: file.size };
    }

    let type = await downloaded(view, partial);

    if (type === undefined) {
      view = await sourceOf(acts, picture, true);
      type = await downloaded(view, partial);
    }

    if (type === undefined) throw new FileUnread();
    const file = new File(folder, nameOf(type, name));
    await partial.move(file);

    return { uri: file.uri, contentType: type, bytes: file.size };
  } catch (cause: unknown) {
    throw cause instanceof FileUnread ? cause : new FileUnread();
  } finally {
    const left = new File(folder, partialName);

    if (left.exists) left.delete();
  }
}

export async function commentFile(
  acts: ReturnType<typeof useHostActs>,
  fileId: string,
  name: string,
): Promise<ServiceFile> {
  const folder = new Directory(Paths.cache, FILES_FOLDER, COMMENT_FILES_FOLDER, fileId);
  const kept = keptIn(folder);

  if (kept !== undefined) return { uri: kept.uri, contentType: kept.type, bytes: kept.size };
  const read = await acts[ACT_KIND.TASKS_COMMENT_FILE_READ]({ fileId });

  if ("failure" in read) {
    throw read.failure === TASK_CALL_FAILURE.NOT_FOUND ? new FileGone() : new FileUnread();
  }

  folder.create({ intermediates: true, idempotent: true });
  const file = await writtenBytes(folder, read.contentType, read.base64, name);

  return { uri: file.uri, contentType: read.contentType, bytes: file.size };
}

export function forgetServiceFiles(): void {
  const folder = new Directory(Paths.cache, FILES_FOLDER);

  if (folder.exists) folder.delete();
}
