import type { DraftCopy } from "@repo/features/draft-text";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { ACT_KIND } from "@repo/host/acts";
import {
  alertFailure,
  BUZZ,
  type Buzz,
  buzz,
  heldPicture,
  KEEP_ACT,
  KEPT_KIND,
  type KeepAct,
  type Keeping,
  type Kept,
  pictureExtension,
  VIEWED_KIND,
  type ViewedPicture,
} from "@repo/ui-native";
import { Predicate } from "effect";
import { setImageAsync, setStringAsync } from "expo-clipboard";
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import { Directory, File, FileMode, Paths } from "expo-file-system";
import { Image } from "expo-image";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import { useMemo } from "react";
import { Share } from "react-native";
import { cachedFile } from "./cached-media.js";
import { useHostActs } from "./host/host-provider.js";
import { createLoaderPicture } from "./loader-picture.js";
import { PICTURE_ORIGIN } from "./picture-origin.js";
import { pictureViewerModule } from "./picture-viewer-module.js";
import { quickLookModule } from "./quick-look-module.js";
import { richPasteboardModule } from "./rich-pasteboard-module.js";

const KEEP_FAILED = {
  [KEEP_ACT.COPY]: "Could not copy to the clipboard. Try again.",
  [KEEP_ACT.SAVE_TO_PHOTOS]: "Could not save that to Photos. Try again.",
  [KEEP_ACT.SHARE]: "Could not open the share sheet. Try again.",
} as const satisfies Record<KeepAct, string>;

const PHOTOS_REFUSED = `${PRODUCT_NAME} can't save to Photos. Allow it in Settings › Privacy & Security › Photos.`;

const KEPT_PREFIX = "kept";

const PICTURE_NAME = "Picture";

const NAME_MAX = 60;

const RICH_HEAD = '<meta charset="utf-8">';

const RICH_FACE = "font-family: -apple-system, sans-serif";

const OPEN_FAILED = "Could not open that. Try again.";

const FETCHED_PREFIX = "fetched";

const WEB_ADDRESS = /^https?:\/\//iu;

const FILE_ADDRESS = "file://";

const DOWNLOADED_PREFIX = "downloaded";

const RECORDING_NAME = "Recording";

const RECORDING_EXTENSION = { PLAYS: "mp4", ELSE: "webm" } as const;

const NAME_EXTENSION = /\.[^./]+$/u;

const RECORDING_UNREAD = "The recording could not be downloaded.";

type KeptVideo = Extract<Kept, { readonly kind: typeof KEPT_KIND.VIDEO }>;

type VideoAddress = Exclude<KeptVideo["source"], string>;

class PhotosRefused extends Error {}

class RecordingUnread extends Error {
  constructor() {
    super(RECORDING_UNREAD);
  }
}

function picturesBytes(source: string) {
  const held = heldPicture(source);

  if (held === undefined) throw new Error("Picture has no bytes in memory.");

  return held;
}

async function fileOf(kept: Kept): Promise<string> {
  if (kept.kind !== KEPT_KIND.PICTURE) {
    if (Predicate.isString(kept.source)) return kept.source;

    throw new Error("Recording has no local file.");
  }

  if (kept.source.startsWith(FILE_ADDRESS)) return kept.source;
  const held = picturesBytes(kept.source);
  const name = kept.name.trim().slice(0, NAME_MAX).trim() || PICTURE_NAME;
  const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, held.base64);

  return cachedFile(KEPT_PREFIX, digest, `${name}.${held.extension}`, held.mediaType, held.base64);
}

async function copied(kept: Kept): Promise<void> {
  if (kept.kind === KEPT_KIND.PICTURE) {
    const bytes = kept.source.startsWith(FILE_ADDRESS)
      ? await new File(kept.source).base64()
      : picturesBytes(kept.source).base64;

    await setImageAsync(bytes);

    return;
  }

  await setStringAsync(await new File(await fileOf(kept)).text());
}

function videoAddressOf(kept: Kept): VideoAddress | undefined {
  return kept.kind === KEPT_KIND.VIDEO && !Predicate.isString(kept.source)
    ? kept.source
    : undefined;
}

function recordingName(kept: KeptVideo): string {
  const name = kept.name.trim().replace(NAME_EXTENSION, "").replaceAll("/", "-");
  const extension = kept.plays === true ? RECORDING_EXTENSION.PLAYS : RECORDING_EXTENSION.ELSE;

  return `${name.slice(0, NAME_MAX).trim() || RECORDING_NAME}.${extension}`;
}

async function withFile(kept: Kept, work: (file: string) => Promise<void>): Promise<void> {
  const address = videoAddressOf(kept);

  if (address === undefined || kept.kind !== KEPT_KIND.VIDEO) {
    await work(await fileOf(kept));

    return;
  }

  const folder = new Directory(Paths.cache, `${DOWNLOADED_PREFIX}-${randomUUID()}`);

  try {
    folder.create({ intermediates: true, idempotent: true });
    const file = new File(folder, recordingName(kept));

    await File.downloadFileAsync(address.uri, file, { headers: { ...address.headers } }).catch(
      () => {
        throw new RecordingUnread();
      },
    );
    await work(file.uri);
  } finally {
    if (folder.exists) folder.delete();
  }
}

async function copiedRich(copy: DraftCopy): Promise<void> {
  const html = `${RICH_HEAD}<span style="${RICH_FACE}">${copy.html}</span>`;

  await richPasteboardModule.copy(html, copy.text);
}

async function savedToPhotos(kept: Kept): Promise<void> {
  const access = await requestPermissionsAsync(true);

  if (!access.granted) throw new PhotosRefused();
  await withFile(kept, async (file) => {
    await Asset.create(file);
  });
}

async function shared(kept: Kept): Promise<void> {
  await withFile(kept, async (file) => {
    await Share.share({ url: file, title: kept.name });
  });
}

const fetching = new Map<string, Promise<string>>();

async function fetchedFile(source: string): Promise<string> {
  const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, source);
  const folder = new Directory(Paths.cache, `${FETCHED_PREFIX}-${digest}`);
  const [fetched] = folder.exists ? folder.list().filter((each) => each instanceof File) : [];

  if (fetched !== undefined) return fetched.uri;
  folder.create({ intermediates: true, idempotent: true });

  return (await File.downloadFileAsync(source, folder, { idempotent: true })).uri;
}

function fetchedPicture(source: string): Promise<string> {
  const under = fetching.get(source);

  if (under !== undefined) return under;
  const begun = fetchedFile(source).finally(() => fetching.delete(source));
  fetching.set(source, begun);

  return begun;
}

function previewFile(kept: Kept): Promise<string> {
  if (kept.kind !== KEPT_KIND.PICTURE || kept.source.startsWith(FILE_ADDRESS)) return fileOf(kept);

  return WEB_ADDRESS.test(kept.source) ? fetchedPicture(kept.source) : fileOf(kept);
}

async function opened(kept: Kept): Promise<void> {
  const file = await previewFile(kept);
  const shown = await quickLookModule.preview(file, kept.name);

  if (!shown) await Share.share({ url: file, title: kept.name });
}

async function viewed(pictures: readonly ViewedPicture[], index: number): Promise<void> {
  const files = await Promise.all(
    pictures.map((picture) =>
      picture.kind === VIEWED_KIND.VIDEO
        ? picture.source
        : loaderPicture(picture.source, picture.title),
    ),
  );

  const shown = await pictureViewerModule.show(
    pictures.map((picture, at) => ({
      kind: picture.kind,
      uri: files[at] ?? picture.source,
      headers: picture.headers ?? null,
      ...picture.place,
      title: picture.title,
      subtitle: picture.subtitle ?? null,
      caption: picture.caption ?? null,
      startSeconds: picture.startSeconds ?? null,
      markAsset: picture.mark?.asset ?? null,
      markInkLight: picture.mark?.ink?.light ?? null,
      markInkDark: picture.mark?.ink?.dark ?? null,
      markEmoji: picture.mark?.emoji?.emoji ?? null,
      markEmojiFill: picture.mark?.emoji?.fill ?? null,
      markEmojiFillDark: picture.mark?.emoji?.fillDark ?? null,
      markEmojiEdge: picture.mark?.emoji?.edge ?? null,
    })),
    index,
  );

  const pressed = pictures[index];

  if (!shown && pressed !== undefined && pressed.kind === VIEWED_KIND.PICTURE) {
    await opened({
      kind: KEPT_KIND.PICTURE,
      source: files[index] ?? pressed.source,
      name: pressed.title,
    });
  }
}

const loaderPicture = createLoaderPicture({
  cachePath: (source) => Image.getCachePathAsync(source),
  readHead: (uri, bytes) => {
    const handle = new File(uri).open(FileMode.ReadOnly);

    return handle.readBytes(bytes).finally(() => handle.close());
  },
  extensionOf: pictureExtension,
  digest: (source) => digestStringAsync(CryptoDigestAlgorithm.SHA256, source),
  namedUri: (folderName, fileName) => {
    const folder = new Directory(Paths.cache, folderName);
    folder.create({ intermediates: true, idempotent: true });

    return new File(folder, fileName).uri;
  },
  exists: (uri) => new File(uri).exists,
  copy: (sourceUri, destinationUri, options) =>
    new File(sourceUri).copy(new File(destinationUri), options),
});

async function loaderKept(kept: Kept): Promise<Kept> {
  if (kept.kind !== KEPT_KIND.PICTURE) return kept;

  return { ...kept, source: await loaderPicture(kept.source, kept.name) };
}

async function currentKept(acts: ReturnType<typeof useHostActs>, kept: Kept): Promise<Kept> {
  const address = videoAddressOf(kept);

  if (address === undefined || kept.kind !== KEPT_KIND.VIDEO) return kept;
  const header = await acts[ACT_KIND.ACCOUNT_PICTURE_HEADER](undefined).catch(() => undefined);

  if (header === undefined || "failure" in header) return kept;

  if (!address.uri.startsWith(`${PICTURE_ORIGIN}/`)) return kept;

  return { ...kept, source: { ...address, headers: header.headers } };
}

const KEEP_WORK = {
  [KEEP_ACT.COPY]: copied,
  [KEEP_ACT.SAVE_TO_PHOTOS]: savedToPhotos,
  [KEEP_ACT.SHARE]: shared,
} as const satisfies Record<KeepAct, (kept: Kept) => Promise<void>>;

export function useKeeping(): Keeping {
  const acts = useHostActs();

  return useMemo(() => {
    const run = (work: () => Promise<void>, failed: string, went: Buzz | undefined): void => {
      work()
        .then(() => {
          if (went !== undefined) buzz(went);
        })
        .catch((cause: unknown) => {
          console.error(failed, cause);
          buzz(BUZZ.ERROR);
          const refused = cause instanceof PhotosRefused;

          alertFailure({
            message: refused ? PHOTOS_REFUSED : failed,
            retry: refused ? undefined : () => run(work, failed, went),
          });
        });
    };

    return {
      open: (kept) => run(() => loaderKept(kept).then(opened), OPEN_FAILED, undefined),
      view: (pictures, index) => run(() => viewed(pictures, index), OPEN_FAILED, undefined),
      keep: (kept, act) =>
        run(
          () =>
            loaderKept(kept)
              .then((held) => currentKept(acts, held))
              .then(KEEP_WORK[act]),
          KEEP_FAILED[act],
          act === KEEP_ACT.COPY
            ? BUZZ.LIGHT
            : act === KEEP_ACT.SAVE_TO_PHOTOS
              ? BUZZ.SUCCESS
              : undefined,
        ),
      copyWords: (words, onCopied) =>
        run(
          () => setStringAsync(words).then(() => onCopied?.()),
          KEEP_FAILED[KEEP_ACT.COPY],
          BUZZ.LIGHT,
        ),
      shareWords: (words) =>
        run(
          () => Share.share({ message: words }).then(() => undefined),
          KEEP_FAILED[KEEP_ACT.SHARE],
          undefined,
        ),
      copyRich: (copy, onCopied) =>
        run(
          () => copiedRich(copy).then(() => onCopied?.()),
          KEEP_FAILED[KEEP_ACT.COPY],
          BUZZ.LIGHT,
        ),
    };
  }, [acts]);
}
