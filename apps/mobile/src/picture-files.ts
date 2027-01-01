import { PRODUCT_PICTURE_FROM } from "@repo/features/analytics";
import type { PictureSourceParams } from "@repo/features/picture-source-wire";
import { ACT_KIND } from "@repo/host/acts";
import { File } from "expo-file-system";
import { Image } from "expo-image";
import type { useHostActs } from "./host/host-provider.js";
import { createKeptPictures, isDataPicture, type PictureSource } from "./kept-pictures.js";
import type { PictureShown } from "./picture-shown.js";

const FILE_SCHEME = "file://";

function existingFile(uri: string): boolean {
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

async function keptFile(uri: string): Promise<string | undefined> {
  const path = await Image.getCachePathAsync(uri);

  return path === null ? undefined : `${FILE_SCHEME}${path}`;
}

const pictures = createKeptPictures({
  exists: existingFile,
  fileOf: keptFile,
  download: (source) => downloaded(source, "memory-disk"),
});

export const knownPictureFile = pictures.known;

export const warmPictureFile = pictures.warm;

export const readPictureAhead = pictures.readAhead;

export async function keptPictureBytes(uri: string): Promise<number | undefined> {
  const file = await warmPictureFile(uri);

  return file === undefined ? undefined : new File(file).size;
}

async function sourceOf(
  acts: ReturnType<typeof useHostActs>,
  picture: PictureSourceParams,
  renew: boolean,
): Promise<PictureSource> {
  const source = await acts[ACT_KIND.ACCOUNT_PICTURE_SOURCE](
    renew ? { ...picture, renew: true } : picture,
  );

  if ("failure" in source) throw new Error(`The picture has no source: ${source.failure}.`);

  return source;
}

function downloaded(
  source: PictureSource,
  cachePolicy: "disk" | "memory-disk" = "disk",
): Promise<boolean> {
  return Image.prefetch([source.uri], {
    cachePolicy,
    ...(source.headers === undefined ? undefined : { headers: { ...source.headers } }),
  });
}

export async function pictureFile(
  acts: ReturnType<typeof useHostActs>,
  picture: PictureSourceParams,
  shown: PictureShown,
): Promise<string> {
  const keep = pictures.keeper();
  const askedAt = performance.now();
  const source = await sourceOf(acts, picture, false);
  let sourcedAt = performance.now();

  if (isDataPicture(source.uri)) return source.uri;
  const kept = await keptFile(source.uri);

  if (kept !== undefined) {
    keep(source.uri, kept);
    shown(PRODUCT_PICTURE_FROM.KEPT, askedAt, { bytes: new File(kept).size, sourcedAt });

    return kept;
  }

  let landed = await downloaded(source);

  if (!landed) {
    const renewed = await sourceOf(acts, picture, true);
    sourcedAt = performance.now();
    landed = await downloaded(renewed);
  }

  const file = landed ? await keptFile(source.uri) : undefined;

  if (file === undefined) throw new Error("The picture was not downloaded.");

  keep(source.uri, file);
  shown(PRODUCT_PICTURE_FROM.DOWNLOADED, askedAt, { bytes: new File(file).size, sourcedAt });

  return file;
}

export async function forgetPictureFiles(): Promise<void> {
  pictures.forget();
  await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]);
}
