import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import { PLAYED_EXTENSION } from "@repo/features/conversation-picture-wire";
import { PICTURE_FILE_EXTENSIONS, pictureExtension } from "@repo/ui-native";
import { Directory, File, Paths } from "expo-file-system";

const WRITING_SUFFIX = ".writing";

const KEPT_EXTENSIONS: readonly string[] = [
  ...PICTURE_FILE_EXTENSIONS,
  ...new Set(PLAYED_EXTENSION.values()),
];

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

function keptOf(file: File, extension: string): KeptMedia {
  return { uri: file.uri, bytes: file.size, kind: KEPT_KIND.get(extension) ?? KEPT_MEDIA.PICTURE };
}

const writing = new Map<string, Promise<string>>();

const PATH_PARTS = /[/\\:]/gu;

const DOTS_ALONE = /^\.*$/u;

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

  return once(new File(Paths.cache, name), base64);
}

export function keptMedia(prefix: string, id: string): KeptMedia | undefined {
  for (const extension of KEPT_EXTENSIONS) {
    const file = new File(Paths.cache, `${prefix}-${id}.${extension}`);

    if (file.exists) return keptOf(file, extension);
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

  return once(new File(Paths.cache, `${prefix}-${id}.${extension}`), base64);
}

export async function cachedFile(
  prefix: string,
  id: string,
  name: string,
  mediaType: string,
  base64: string,
  place?: string,
): Promise<string> {
  const owner = new Directory(Paths.cache, `${prefix}-${id}`);
  const folder = place === undefined ? owner : new Directory(owner, place);
  folder.create({ intermediates: true, idempotent: true });
  const trimmed = name.replace(PATH_PARTS, "_").trim();
  const safe = DOTS_ALONE.test(trimmed) ? UNNAMED : trimmed;
  const pdf = mediaType === AGENT_ATTACHMENT_TYPE.PDF;

  const named =
    pdf && !safe.toLowerCase().endsWith(PDF_EXTENSION) ? `${safe}${PDF_EXTENSION}` : safe;

  return once(new File(folder, named), base64);
}
