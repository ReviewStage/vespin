import { fileSafeName } from "@repo/features/file-safe-name";
import { sniffImageType } from "@repo/features/image-signature";
import type { RelocationOptions } from "expo-file-system";

const PICTURE_NAME = "Picture";

const NAME_MAX = 60;

const WEB_ADDRESS = /^https?:\/\//iu;

const FILE_ADDRESS = "file://";

const LOADER_PREFIX = "loaded";

const SIGNATURE_BYTES = 16;

export interface LoaderPictureSeam {
  readonly cachePath: (source: string) => Promise<string | null>;
  readonly readHead: (uri: string, bytes: number) => Promise<Uint8Array>;
  readonly extensionOf: (type: string) => string | undefined;
  readonly digest: (source: string) => Promise<string>;
  readonly namedUri: (folderName: string, fileName: string) => string;
  readonly exists: (uri: string) => boolean;
  readonly copy: (
    sourceUri: string,
    destinationUri: string,
    options?: RelocationOptions,
  ) => Promise<void>;
}

export function createLoaderPicture(
  seam: LoaderPictureSeam,
): (source: string, name: string) => Promise<string> {
  const copying = new Map<string, Promise<void>>();

  async function ensureCopied(sourceUri: string, destinationUri: string): Promise<void> {
    if (seam.exists(destinationUri)) return;
    const under = copying.get(destinationUri);

    if (under !== undefined) {
      await under;

      return;
    }

    const work = seam
      .copy(sourceUri, destinationUri, { overwrite: true })
      .finally(() => copying.delete(destinationUri));

    copying.set(destinationUri, work);
    await work;
  }

  return async (source: string, name: string): Promise<string> => {
    if (!WEB_ADDRESS.test(source)) return source;
    const path = await seam.cachePath(source);

    if (path === null) return source;
    const cachedUri = `${FILE_ADDRESS}${path}`;
    const head = await seam.readHead(cachedUri, SIGNATURE_BYTES);
    const type = sniffImageType(head);
    const extension = type === undefined ? undefined : seam.extensionOf(type);

    if (extension === undefined) return cachedUri;
    const digest = await seam.digest(source);

    const namedUri = seam.namedUri(
      `${LOADER_PREFIX}-${digest}`,
      `${fileSafeName(name.trim().slice(0, NAME_MAX), PICTURE_NAME)}.${extension}`,
    );

    await ensureCopied(cachedUri, namedUri);

    return namedUri;
  };
}
