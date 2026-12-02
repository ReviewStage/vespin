/**
 * use-description-pictures.ts -- a description's pictures as the task page draws them: each read through the host as the panel's description reads one (`TASKS_PICTURE_READ`), a picture drawn from its bytes and a video or a sound clip from a file of the app's caches, never from the address its words name it by.
 *
 * A description names its pictures by their address on vespin.dev
 * (`@repo/features/description-attachment-link`), which only the task's
 * readers may fetch, on their own sign-in. The host fetches each on the
 * account's behalf, in its own request path, and answers its bytes, so no
 * credential leaves the host and no vespin.dev picture is fetched by its
 * address: one still on its way stands as its well, and one that could not
 * be read, or a vespin.dev address that names no description's picture,
 * says so in its place. A PDF a description keeps as it keeps a picture is
 * written under the app's caches and drawn as its file's chip, as the
 * panel's description draws it.
 *
 * A picture or a video the task's read names by its media type
 * (`fileTypes`), its own description's, is drawn from the service's address
 * instead, by expo-image or expo-video, with the header its read carries,
 * each reading its own source where it is drawn under the page's
 * `PicturesProvider` (`usePictures`); a clip, a PDF, and a picture copied in
 * from another task's description are read through the host as before.
 */

import { base64Bytes } from "@repo/features/agent-wire";
import { PRODUCT_PICTURE_FROM, PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { sizeLabel } from "@repo/features/attachment-model";
import { isAudioType } from "@repo/features/conversation-picture-wire";
import { descriptionAttachmentOf } from "@repo/features/description-attachment-link";
import { DESCRIPTION_FILE_TYPE } from "@repo/features/description-attachment-wire";
import { drawnPictureAddresses } from "@repo/features/drawn-pictures";
import { isLinkHome } from "@repo/features/link-home";
import { formatBytes } from "@repo/features/number-format";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { PICTURE_TYPE } from "@repo/features/picture-wire";
import { TASK_CALL_FAILURE } from "@repo/features/tasks-view";
import { PLAYABLE_VIDEO_TYPE } from "@repo/features/video-signature";
import { ACT_KIND } from "@repo/host/acts";
import type { MarkdownFile, MarkdownVideo, PictureRef } from "@repo/ui-native";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  cachedFile,
  cachedPicture,
  cachedPlayed,
  KEPT_MEDIA,
  type KeptMediaKind,
  keptMedia,
} from "../cached-media.js";
import { useHostActs } from "../host/host-provider.js";
import { openInSafari } from "../open-link.js";
import { usePictureShownCount } from "../picture-shown.js";
import { FileGone, type ServiceFile, serviceFile } from "../service-file.js";
import { usePictures } from "../use-pictures.js";

/** The prefix a description's video or sound clip is written under in the app's caches. */
const DESCRIPTION_MEDIA_PREFIX = "description";

/** What a video or a sound clip in a description is called where its player stands. */
const PLAYED_LABEL = { VIDEO: "Video", AUDIO: "Sound clip" } as const;

/** The name a description's PDF is written under in the app's caches, in a folder of its own, which the share sheet saves it as. */
const PDF_NAME = "Attachment.pdf";

/** The media types a description's picture is drawn by. */
const PICTURE_TYPES: ReadonlySet<string> = new Set(Object.values(PICTURE_TYPE));

/** The media types a description's picture is played by. */
const VIDEO_TYPES: ReadonlySet<string> = new Set(Object.values(PLAYABLE_VIDEO_TYPE));

/** How a picture's read stands: drawn from its `data:` address, played from its file as a video or a sound clip, opened from its file as a chip, or unread for good. */
const PICTURE_READ = {
  PICTURE: "picture",
  VIDEO: "video",
  AUDIO: "audio",
  FILE: "file",
  UNREAD: "unread",
} as const;

/** One picture's read, once it has landed. */
type PictureRead =
  | {
      readonly kind:
        | typeof PICTURE_READ.PICTURE
        | typeof PICTURE_READ.VIDEO
        | typeof PICTURE_READ.AUDIO;
      readonly source: string;
    }
  | { readonly kind: typeof PICTURE_READ.FILE; readonly source: string; readonly size: string }
  | { readonly kind: typeof PICTURE_READ.UNREAD };

/** How a file an earlier read wrote is drawn, by what it holds. */
const KEPT_READ = {
  [KEPT_MEDIA.PICTURE]: PICTURE_READ.PICTURE,
  [KEPT_MEDIA.VIDEO]: PICTURE_READ.VIDEO,
  [KEPT_MEDIA.AUDIO]: PICTURE_READ.AUDIO,
} as const satisfies Record<KeptMediaKind, PictureRead["kind"]>;

/** The pictures read, by the description that owns each, then by its id. */
type PicturesRead = ReadonlyMap<string, ReadonlyMap<string, PictureRead>>;

/** The description's own files the task's read names, by the task they are kept on and each one's media type by its id. */
export interface DescriptionFiles {
  readonly taskId: string;
  readonly types: Readonly<Record<string, string>> | undefined;
}

/** How the description's words draw its pictures, handed to `Markdown` as they are. */
export interface DescriptionPictures {
  /** What a picture is drawn from: one kept by its id, which it reads where it is drawn, its bytes once read, none while on its way, and `null` where it cannot be drawn; any address off vespin.dev as it is written. */
  readonly pictureSource: (written: string) => PictureRef | null | undefined;
  /** The video or sound clip a description's picture is, once read; none for a picture or any other address. */
  readonly videoAt: (written: string) => MarkdownVideo | undefined;
  /** The file a description's picture is, such as a PDF, once read; none for a picture or any other address. */
  readonly fileAt: (written: string) => MarkdownFile | undefined;
}

/** Nothing read yet. */
const NOTHING_READ: PicturesRead = new Map();

/** The picture a vespin.dev address drawn as one names, where it names one; none for an address elsewhere, or one the app scheme spells, which the words never draw. */
function namedPicture(written: string) {
  const url = URL.canParse(written) ? new URL(written) : undefined;

  if (url === undefined || url.protocol !== "https:" || !isLinkHome(url)) return undefined;

  return { ref: descriptionAttachmentOf(written) };
}

/** `read` with one more picture's read, under its description and its id. */
function withRead(
  read: PicturesRead,
  owner: string,
  id: string,
  picture: PictureRead,
): PicturesRead {
  const ofOwner = new Map(read.get(owner) ?? []).set(id, picture);

  return new Map(read).set(owner, ofOwner);
}

/** What a picture's bytes are drawn as, by its type: a picture, a video, a PDF as its file, and unread for any other type. */
async function readOf(id: string, contentType: string, base64: string): Promise<PictureRead> {
  if (contentType === DESCRIPTION_FILE_TYPE.PDF) {
    const source = await cachedFile(DESCRIPTION_MEDIA_PREFIX, id, PDF_NAME, contentType, base64);

    return { kind: PICTURE_READ.FILE, source, size: sizeLabel(base64) };
  }

  const played = VIDEO_TYPES.has(contentType)
    ? PICTURE_READ.VIDEO
    : isAudioType(contentType)
      ? PICTURE_READ.AUDIO
      : undefined;

  if (played !== undefined) {
    const source = await cachedPlayed(DESCRIPTION_MEDIA_PREFIX, id, contentType, base64);

    return { kind: played, source };
  }

  if (!PICTURE_TYPES.has(contentType)) return { kind: PICTURE_READ.UNREAD };

  // Note that a picture is written to a file as it lands, as an agent's is, so a press opens Quick Look on that file at once rather than hashing and writing its bytes first.
  const written = await cachedPicture(DESCRIPTION_MEDIA_PREFIX, id, contentType, base64);

  return { kind: PICTURE_READ.PICTURE, source: written ?? `data:${contentType};base64,${base64}` };
}

/** How a file the task's read names is drawn from the service's address: as a picture, as a video, or not at all, read through the host. */
function addressedKind(
  files: DescriptionFiles | undefined,
  ref: { readonly taskId: string; readonly attachmentId: string } | undefined,
): typeof PICTURE_READ.PICTURE | typeof PICTURE_READ.VIDEO | undefined {
  const type =
    ref === undefined || ref.taskId !== files?.taskId ? undefined : files.types?.[ref.attachmentId];

  if (type === undefined) return undefined;

  if (PICTURE_TYPES.has(type)) return PICTURE_READ.PICTURE;

  return VIDEO_TYPES.has(type) ? PICTURE_READ.VIDEO : undefined;
}

/** What a downloaded file of the description is drawn as, by the type the task's read names: a clip played from it, a PDF opened as its chip, and unread for any other type. */
function downloadedRead(type: string, file: ServiceFile): PictureRead {
  if (type === DESCRIPTION_FILE_TYPE.PDF) {
    return { kind: PICTURE_READ.FILE, source: file.uri, size: formatBytes(file.bytes) };
  }

  return isAudioType(type)
    ? { kind: PICTURE_READ.AUDIO, source: file.uri }
    : { kind: PICTURE_READ.UNREAD };
}

/**
 * The description's pictures as `body` draws them, each read once through
 * the host while the page stands, as its own description's or, where a
 * picture was copied across, as the description that owns it, which only
 * that description's readers may read. Note that a picture the service
 * answers is not there, or one of a type it cannot draw, stands unread for
 * good, while one whose read got no answer is forgotten, so the next change
 * to the words asks for it again, as an Inbox thread's files are
 * (`useThreadMedia`).
 */
export function useDescriptionPictures(
  body: string | undefined,
  files?: DescriptionFiles,
): DescriptionPictures {
  const acts = useHostActs();
  const shown = usePictureShownCount(PRODUCT_PICTURE_KIND.DESCRIPTION);
  const [read, setRead] = useState<PicturesRead>(NOTHING_READ);
  // The pictures asked for, by owner then id, so each is asked for once while the page stands.
  const asked = useRef(new Map<string, Set<string>>());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (body === undefined) return;

    for (const address of drawnPictureAddresses(body)) {
      const ref = namedPicture(address)?.ref;

      // Note that a picture or a video the task's read names is drawn from its address where it stands, never read here.
      if (ref === undefined || addressedKind(files, ref) !== undefined) continue;
      const { taskId: owner, attachmentId: id } = ref;
      const ofOwner = asked.current.get(owner) ?? new Set<string>();

      if (ofOwner.has(id)) continue;
      asked.current.set(owner, ofOwner.add(id));

      const landed = (picture: PictureRead) => {
        if (mounted.current) setRead((held) => withRead(held, owner, id, picture));
      };

      const type = owner === files?.taskId ? files.types?.[id] : undefined;

      // Note that a clip or a PDF the task's read names by its type is downloaded once under the app's caches with the header its read carries (`serviceFile`); any other is read through the host as before.
      if (type !== undefined) {
        serviceFile(acts, { owner: PICTURE_OWNER.TASK, taskId: owner, attachmentId: id }, PDF_NAME)
          .then((file) => landed(downloadedRead(type, file)))
          .catch((cause: unknown) => {
            if (cause instanceof FileGone) landed({ kind: PICTURE_READ.UNREAD });
            else asked.current.get(owner)?.delete(id);
          });
        continue;
      }

      const askedAt = performance.now();
      // Note that a picture, a video, or a clip shown before draws from the file its first read wrote, asking the host nothing; a PDF stands under its own name, so it is read as before.
      const kept = keptMedia(DESCRIPTION_MEDIA_PREFIX, id);

      if (kept !== undefined) {
        landed({ kind: KEPT_READ[kept.kind], source: kept.uri });

        if (kept.kind === KEPT_MEDIA.PICTURE)
          shown(PRODUCT_PICTURE_FROM.KEPT, askedAt, { bytes: kept.bytes });
        continue;
      }

      acts[ACT_KIND.TASKS_PICTURE_READ]({ taskId: owner, attachmentId: id })
        .then(async (answer) => {
          if ("base64" in answer) {
            const picture = await readOf(id, answer.contentType, answer.base64);
            landed(picture);

            if (picture.kind === PICTURE_READ.PICTURE) {
              shown(PRODUCT_PICTURE_FROM.READ, askedAt, { bytes: base64Bytes(answer.base64) });
            }

            return;
          }

          // Note that a picture not there stays so, while one that got no answer is asked for again on the words' next change.
          if (answer.failure === TASK_CALL_FAILURE.NOT_FOUND) landed({ kind: PICTURE_READ.UNREAD });
          else asked.current.get(owner)?.delete(id);
        })
        .catch((cause: unknown) => {
          asked.current.get(owner)?.delete(id);
          console.error("A description's picture was not read.", cause);
        });
    }
  }, [acts, body, files, shown]);

  // Note that only the pictures are read ahead, through the loader, since a video's player reads its own.
  const pictureIds = useMemo(
    () =>
      body === undefined
        ? []
        : drawnPictureAddresses(body).flatMap((address) => {
            const ref = namedPicture(address)?.ref;

            return ref !== undefined && addressedKind(files, ref) === PICTURE_READ.PICTURE
              ? [ref.attachmentId]
              : [];
          }),
    [body, files],
  );

  const pictures = usePictures(PICTURE_OWNER.TASK, files?.taskId ?? "", pictureIds);

  return useMemo(() => {
    const readAt = (written: string) => {
      const named = namedPicture(written);

      if (named === undefined) return undefined;
      const kind = addressedKind(files, named.ref);

      if (named.ref !== undefined && kind !== undefined) {
        return { picture: { kind, ref: pictures.refOf(named.ref.attachmentId) } as const };
      }

      return {
        picture:
          named.ref === undefined
            ? ({ kind: PICTURE_READ.UNREAD } as const)
            : read.get(named.ref.taskId)?.get(named.ref.attachmentId),
      };
    };

    return {
      pictureSource: (written) => {
        const at = readAt(written);

        // Note that a vespin.dev picture is never drawn from its address, which would fetch it with no sign-in.
        if (at === undefined) return written;

        if (at.picture === undefined) return undefined;

        if ("ref" in at.picture)
          return at.picture.kind === PICTURE_READ.PICTURE ? at.picture.ref : null;

        return at.picture.kind === PICTURE_READ.PICTURE ? at.picture.source : null;
      },
      videoAt: (written) => {
        const picture = readAt(written)?.picture;

        if (picture?.kind === PICTURE_READ.AUDIO) {
          return { source: picture.source, label: PLAYED_LABEL.AUDIO, audio: true };
        }

        // A video the system's player cannot read, such as a WebM, opens on vespin.dev in Safari, which plays it; one read by its id whose source failed is read again on Try again.
        if (picture?.kind !== PICTURE_READ.VIDEO) return undefined;

        return "ref" in picture
          ? {
              source: picture.ref,
              label: PLAYED_LABEL.VIDEO,
              onOpenElsewhere: () => openInSafari(written),
              onRetry: () => pictures.retry(picture.ref.pictureId),
            }
          : {
              source: picture.source,
              label: PLAYED_LABEL.VIDEO,
              onOpenElsewhere: () => openInSafari(written),
            };
      },
      fileAt: (written) => {
        const picture = readAt(written)?.picture;

        return picture !== undefined && !("ref" in picture) && picture.kind === PICTURE_READ.FILE
          ? { source: picture.source, mediaType: DESCRIPTION_FILE_TYPE.PDF, size: picture.size }
          : undefined;
      },
    };
  }, [files, pictures, read]);
}
