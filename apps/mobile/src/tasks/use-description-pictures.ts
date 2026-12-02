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

const DESCRIPTION_MEDIA_PREFIX = "description";

const PLAYED_LABEL = { VIDEO: "Video", AUDIO: "Sound clip" } as const;

const PDF_NAME = "Attachment.pdf";

const PICTURE_TYPES: ReadonlySet<string> = new Set(Object.values(PICTURE_TYPE));

const VIDEO_TYPES: ReadonlySet<string> = new Set(Object.values(PLAYABLE_VIDEO_TYPE));

const PICTURE_READ = {
  PICTURE: "picture",
  VIDEO: "video",
  AUDIO: "audio",
  FILE: "file",
  UNREAD: "unread",
} as const;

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

const KEPT_READ = {
  [KEPT_MEDIA.PICTURE]: PICTURE_READ.PICTURE,
  [KEPT_MEDIA.VIDEO]: PICTURE_READ.VIDEO,
  [KEPT_MEDIA.AUDIO]: PICTURE_READ.AUDIO,
} as const satisfies Record<KeptMediaKind, PictureRead["kind"]>;

type PicturesRead = ReadonlyMap<string, ReadonlyMap<string, PictureRead>>;

export interface DescriptionFiles {
  readonly taskId: string;
  readonly types: Readonly<Record<string, string>> | undefined;
}

export interface DescriptionPictures {
  readonly pictureSource: (written: string) => PictureRef | null | undefined;
  readonly videoAt: (written: string) => MarkdownVideo | undefined;
  readonly fileAt: (written: string) => MarkdownFile | undefined;
}

const NOTHING_READ: PicturesRead = new Map();

function namedPicture(written: string) {
  const url = URL.canParse(written) ? new URL(written) : undefined;

  if (url === undefined || url.protocol !== "https:" || !isLinkHome(url)) return undefined;

  return { ref: descriptionAttachmentOf(written) };
}

function withRead(
  read: PicturesRead,
  owner: string,
  id: string,
  picture: PictureRead,
): PicturesRead {
  const ofOwner = new Map(read.get(owner) ?? []).set(id, picture);

  return new Map(read).set(owner, ofOwner);
}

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

  const written = await cachedPicture(DESCRIPTION_MEDIA_PREFIX, id, contentType, base64);

  return { kind: PICTURE_READ.PICTURE, source: written ?? `data:${contentType};base64,${base64}` };
}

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

function downloadedRead(type: string, file: ServiceFile): PictureRead {
  if (type === DESCRIPTION_FILE_TYPE.PDF) {
    return { kind: PICTURE_READ.FILE, source: file.uri, size: formatBytes(file.bytes) };
  }

  return isAudioType(type)
    ? { kind: PICTURE_READ.AUDIO, source: file.uri }
    : { kind: PICTURE_READ.UNREAD };
}

export function useDescriptionPictures(
  body: string | undefined,
  files?: DescriptionFiles,
): DescriptionPictures {
  const acts = useHostActs();
  const shown = usePictureShownCount(PRODUCT_PICTURE_KIND.DESCRIPTION);
  const [read, setRead] = useState<PicturesRead>(NOTHING_READ);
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

      if (ref === undefined || addressedKind(files, ref) !== undefined) continue;
      const { taskId: owner, attachmentId: id } = ref;
      const ofOwner = asked.current.get(owner) ?? new Set<string>();

      if (ofOwner.has(id)) continue;
      asked.current.set(owner, ofOwner.add(id));

      const landed = (picture: PictureRead) => {
        if (mounted.current) setRead((held) => withRead(held, owner, id, picture));
      };

      const type = owner === files?.taskId ? files.types?.[id] : undefined;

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

          if (answer.failure === TASK_CALL_FAILURE.NOT_FOUND) landed({ kind: PICTURE_READ.UNREAD });
          else asked.current.get(owner)?.delete(id);
        })
        .catch((cause: unknown) => {
          asked.current.get(owner)?.delete(id);
          console.error("A description's picture was not read.", cause);
        });
    }
  }, [acts, body, files, shown]);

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
