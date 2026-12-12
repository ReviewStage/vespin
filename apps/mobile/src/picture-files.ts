import { PRODUCT_PICTURE_FROM } from "@repo/features/analytics";
import { createPicturePathCache } from "@repo/features/picture-chips";
import type { PictureSourceParams } from "@repo/features/picture-source-wire";
import { ACT_KIND } from "@repo/host/acts";
import { File } from "expo-file-system";
import { Image } from "expo-image";
import type { useHostActs } from "./host/host-provider.js";
import type { PictureShown } from "./picture-shown.js";

const FILE_SCHEME = "file://";

const DATA_SCHEME = "data:";

const picturePaths = createPicturePathCache();

const warmingPaths = new Map<string, Promise<string | undefined>>();

let cacheGeneration = 0;

type PictureSource = { readonly uri: string; readonly headers?: Readonly<Record<string, string>> };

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

export function knownPictureFile(uri: string): string | undefined {
  const hit = picturePaths.get(uri);

  if (hit === undefined) return undefined;

  if (existingFile(hit)) return hit;
  picturePaths.delete(uri);

  return undefined;
}

export function warmPictureFile(uri: string): Promise<string | undefined> {
  if (uri.startsWith(DATA_SCHEME)) return Promise.resolve(undefined);
  const hit = knownPictureFile(uri);

  if (hit !== undefined) return Promise.resolve(hit);
  const pending = warmingPaths.get(uri);

  if (pending !== undefined) return pending;
  const generation = cacheGeneration;

  const read = keptFile(uri)
    .then((file) => {
      if (file !== undefined && generation === cacheGeneration && existingFile(file)) {
        picturePaths.set(uri, file);

        return file;
      }

      return undefined;
    })
    .catch(() => undefined)
    .finally(() => {
      if (warmingPaths.get(uri) === read) warmingPaths.delete(uri);
    });

  warmingPaths.set(uri, read);

  return read;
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

function downloaded(source: PictureSource): Promise<boolean> {
  return Image.prefetch([source.uri], {
    cachePolicy: "disk",
    ...(source.headers === undefined ? undefined : { headers: { ...source.headers } }),
  });
}

export async function pictureFile(
  acts: ReturnType<typeof useHostActs>,
  picture: PictureSourceParams,
  shown: PictureShown,
): Promise<string> {
  const generation = cacheGeneration;
  const askedAt = performance.now();
  const source = await sourceOf(acts, picture, false);
  let sourcedAt = performance.now();

  if (source.uri.startsWith(DATA_SCHEME)) return source.uri;
  const kept = await keptFile(source.uri);

  if (kept !== undefined) {
    if (generation === cacheGeneration) picturePaths.set(source.uri, kept);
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

  if (generation === cacheGeneration) picturePaths.set(source.uri, file);
  shown(PRODUCT_PICTURE_FROM.DOWNLOADED, askedAt, { bytes: new File(file).size, sourcedAt });

  return file;
}

export async function forgetPictureFiles(): Promise<void> {
  cacheGeneration += 1;
  picturePaths.clear();
  warmingPaths.clear();
  await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]);
}
