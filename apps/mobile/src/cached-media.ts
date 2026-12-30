import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import { PLAYED_EXTENSION } from "@repo/features/conversation-picture-wire";
import { fileSafeName } from "@repo/features/file-safe-name";
import { PICTURE_FILE_EXTENSIONS, pictureExtension } from "@repo/ui-native";
import { Directory, File, Paths } from "expo-file-system";
import { onAccountEnd } from "./account-session.js";

const MEDIA_FOLDER = "account-media";

const WRITING_SUFFIX = ".writing";

onAccountEnd(() => {
  const folder = mediaFolder();

  if (folder.exists) folder.delete();
});

export function mediaFolder(...names: readonly string[]): Directory {
  return new Directory(Paths.cache, MEDIA_FOLDER, ...names);
}

export const KEPT_MEDIA = {
  PICTURE: "picture",
  VIDEO: "video",
  AUDIO: "audio",
} as const;

export type KeptMediaKind = (typeof KEPT_MEDIA)[keyof typeof KEPT_MEDIA];

const KEPT_KIND: ReadonlyMap<string, KeptMediaKind> = new Map([
  ...PICTURE_FILE_EXTENSIONS.map((extension) => [extension, KEPT_MEDIA.PICTURE] as const),
  ...[...PLAYED_EXTENSION].map(
    ([type, extension]) =>
      [extension, type.startsWith("video/") ? KEPT_MEDIA.VIDEO : KEPT_MEDIA.AUDIO] as const,
  ),
]);

export interface KeptMedia {
  readonly uri: string;
  readonly bytes: number;
  readonly kind: KeptMediaKind;
}

const writing = new Map<string, Promise<string>>();

const UNNAMED = "file";

const PDF_EXTENSION = ".pdf";

async function written(file: File, base64: string): Promise<string> {
  const partial = new File(file.parentDirectory, `${file.name}${WRITING_SUFFIX}`);

  if (partial.exists) partial.delete();
  await partial.write(base64, { encoding: "base64" });
  await partial.move(file, { overwrite: true });

  return file.uri;
}

function once(file: File, base64: string): Promise<string> {
  if (file.exists) return Promise.resolve(file.uri);
  const under = writing.get(file.uri);

  if (under !== undefined) return under;
  file.parentDirectory.create({ intermediates: true, idempotent: true });
  const write = written(file, base64).finally(() => writing.delete(file.uri));
  writing.set(file.uri, write);

  return write;
}

export async function cachedPlayed(
  prefix: string,
  id: string,
  contentType: string,
  base64: string,
): Promise<string> {
  const extension = PLAYED_EXTENSION.get(contentType);
  const name = extension === undefined ? `${prefix}-${id}` : `${prefix}-${id}.${extension}`;

  return once(new File(mediaFolder(), name), base64);
}

export function keptMedia(prefix: string, id: string): KeptMedia | undefined {
  for (const [extension, kind] of KEPT_KIND) {
    const file = new File(mediaFolder(), `${prefix}-${id}.${extension}`);

    if (file.exists) return { uri: file.uri, bytes: file.size, kind };
  }

  return undefined;
}

export async function cachedPicture(
  prefix: string,
  id: string,
  contentType: string,
  base64: string,
): Promise<string | undefined> {
  const extension = pictureExtension(contentType);

  if (extension === undefined) return undefined;

  return once(new File(mediaFolder(), `${prefix}-${id}.${extension}`), base64);
}

export async function cachedFile(
  prefix: string,
  id: string,
  name: string,
  mediaType: string,
  base64: string,
  place?: string,
): Promise<string> {
  const folder = mediaFolder(`${prefix}-${id}`, ...(place === undefined ? [] : [place]));
  const safe = fileSafeName(name, UNNAMED);
  const pdf = mediaType === AGENT_ATTACHMENT_TYPE.PDF;

  const named =
    pdf && !safe.toLowerCase().endsWith(PDF_EXTENSION) ? `${safe}${PDF_EXTENSION}` : safe;

  return once(new File(folder, named), base64);
}
