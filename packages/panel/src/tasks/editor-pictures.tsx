import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { PRODUCT_ATTACHMENT_KIND } from "@repo/features/analytics";
import { base64Of } from "@repo/features/attached-files";
import {
  descriptionAttachmentAddress,
  descriptionAttachmentOf,
} from "@repo/features/description-attachment-link";
import { DESCRIPTION_FILE_TYPE } from "@repo/features/description-attachment-wire";
import { startsLikePdf } from "@repo/features/media-signature";
import { formatBytes } from "@repo/features/number-format";
import { PICTURE_BOUNDS } from "@repo/features/picture-wire";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { PICTURE_KEEP_FAILURE } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import {
  ATTACHMENT_CHIP_STATE,
  BUTTON_VARIANT,
  CAPTION_LEAVE,
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_PADDING,
  CaptionField,
  type CaptionLeave,
  Card,
  FoldingButton,
  FormField,
  MENU_SURFACE_ELEMENT,
  MENU_SURFACE_FLOW,
  MenuSurface,
  TextField,
  UPLOAD_COVER_SIZE,
  UPLOAD_COVER_STATE,
  UploadCover,
  useFilePicker,
} from "@repo/ui";
import { CaptionsIcon, GLYPH, Maximize2Icon, TextCursorInputIcon } from "@repo/ui/icons";
import { PICTURE_STATE, usePicture } from "@repo/ui/picture-read";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { actMutation } from "../act-mutations.js";
import { useAppCommand } from "../app-commands.js";
import { countAttachmentTooLarge } from "../attachment-too-large.js";
import { copyPictureWithWordsThroughShell } from "../copy-feedback.js";
import {
  type DescriptionEditorHandle,
  type DescriptionEditorPictures,
  PICTURE_LEAVE,
  type PictureLeave,
  type PictureNode,
  type PictureNodeDoors,
  type PictureTaken,
} from "../description-editor/contract.js";
import { failureShown, pictureUnread } from "../failure-report.js";
import { encodeImage } from "../feedback-images.js";
import { isVideoDataUrl } from "../media-data-url.js";
import {
  isPdfDataUrl,
  PdfFile,
  PICTURE_BLOCK_CLASS,
  PICTURE_FRAME_CLASS,
  PICTURE_IMAGE_CLASS,
  PICTURE_PENDING_CLASS,
  PictureBlock,
} from "../picture-block.js";
import { isPdfUpload } from "../picture-files.js";
import { keepPictureRead, pictureQuery } from "../picture-query.js";
import {
  type DescriptionPicturesDoor,
  useDescriptionPicturesDoor,
} from "./description-pictures.js";
import { documentScrollerOf } from "./document-frame.js";
import { useMediaCommentCounts } from "./media-comment-counts.js";

const UPLOAD_WORDS = {
  NOT_A_PICTURE: "This file is not a picture a description can keep.",
  TOO_MANY: "This description already holds as many pictures as it can.",
  NOT_COPIED: "Couldn't load the picture from its description.",
  FAILED: "The image could not be uploaded.",
  PDF_FAILED: "The PDF could not be uploaded.",
  NOT_A_PDF: "This file is not a PDF a description can keep.",
  PDF_TOO_LARGE: `This PDF is larger than the ${formatBytes(AGENT_BOUNDS.MAX_PDF_BYTES)} a description keeps.`,
} as const;

const TOOL = {
  ALT: "Alt text",
  CAPTION: "Caption",
  ENLARGE: "Enlarge",
  DELETE: "Delete",
} as const;

const CAPTION_PLACEHOLDER = "Write a caption";

const CAPTION_LEFT_TO = {
  [CAPTION_LEAVE.UP]: PICTURE_LEAVE.UP,
  [CAPTION_LEAVE.DOWN]: PICTURE_LEAVE.DOWN,
  [CAPTION_LEAVE.NEW_LINE]: PICTURE_LEAVE.NEW_LINE,
} as const satisfies Record<CaptionLeave, PictureLeave>;

const TOOLS_WORDED_PX = 360;

const TOOLS_ROOM_PX = 44;

interface PictureTool {
  readonly label: string;
  readonly icon: ReactNode;
  readonly run: () => void;
  readonly danger?: boolean;
}

const CHOSEN_TYPES = "image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,.heic,.heif";

const UPLOAD = { SENDING: "sending", FAILED: "failed" } as const;

type Upload =
  | { readonly kind: typeof UPLOAD.SENDING; readonly url?: string | undefined }
  | {
      readonly kind: typeof UPLOAD.FAILED;
      readonly url?: string | undefined;
      readonly reason: string;
      readonly taken: PictureTaken;
      readonly again: boolean;
    };

interface DrawnPicture {
  readonly key: number;
  readonly element: HTMLElement;
  readonly picture: PictureNode;
  readonly selected: boolean;
  readonly doors: PictureNodeDoors;
}

function keepFailedWords(failure: string | undefined, url: string): string {
  if (failure === PICTURE_KEEP_FAILURE.TOO_MANY) return UPLOAD_WORDS.TOO_MANY;

  return isPdfDataUrl(url) ? UPLOAD_WORDS.PDF_FAILED : UPLOAD_WORDS.FAILED;
}

function dataUrlOf(mediaType: string, base64: string): string {
  return `data:${mediaType};base64,${base64}`;
}

async function pdfUrl(file: File): Promise<{ readonly url: string } | { readonly reason: string }> {
  if (file.size > AGENT_BOUNDS.MAX_PDF_BYTES) {
    countAttachmentTooLarge(PRODUCT_ATTACHMENT_KIND.PDF, file.size);

    return { reason: UPLOAD_WORDS.PDF_TOO_LARGE };
  }

  const bytes = await file.arrayBuffer().then(
    (buffer) => new Uint8Array(buffer),
    () => undefined,
  );

  if (bytes === undefined || !startsLikePdf(bytes)) return { reason: UPLOAD_WORDS.NOT_A_PDF };

  return { url: dataUrlOf(DESCRIPTION_FILE_TYPE.PDF, base64Of(bytes)) };
}

async function encodedUrl(
  file: File,
): Promise<{ readonly url: string } | { readonly reason: string }> {
  if (isPdfUpload(file)) return pdfUrl(file);
  const read = await encodeImage(file, PICTURE_BOUNDS.MAX_BYTES);

  if ("unreadable" in read) return { reason: read.unreadable ?? UPLOAD_WORDS.NOT_A_PICTURE };

  return { url: dataUrlOf(read.image.mediaType, read.image.base64) };
}

function UploadingPicture({
  upload,
  alt,
  onRetry,
  onRemove,
}: {
  upload: Upload | undefined;
  alt: string;
  onRetry: (taken: PictureTaken) => void;
  onRemove: () => void;
}): React.JSX.Element {
  const url = upload?.url;
  const sending = upload?.kind === UPLOAD.SENDING;
  const failed = upload?.kind === UPLOAD.FAILED ? upload : undefined;
  const retry = failed?.again === true ? () => onRetry(failed.taken) : undefined;
  const name = alt === "" ? (url !== undefined && isPdfDataUrl(url) ? "PDF" : "Picture") : alt;

  const failure = failureShown({
    surface: FAILURE_SURFACE.PICTURE_KEEP,
    cause: upload ?? FAILURE_CONDITION.NOT_KEPT,
    ...(failed === undefined ? undefined : { refused: true }),
  });

  const words = failed?.reason ?? UPLOAD_WORDS.FAILED;

  if (url !== undefined && isPdfDataUrl(url)) {
    return (
      <span className={PICTURE_BLOCK_CLASS} data-upload={upload?.kind ?? UPLOAD.FAILED}>
        <PdfFile
          url={url}
          name={name}
          state={sending ? ATTACHMENT_CHIP_STATE.UPLOADING : ATTACHMENT_CHIP_STATE.FAILED}
          {...(sending ? {} : { failure: words, reported: failure, onRetry: retry, onRemove })}
        />
      </span>
    );
  }

  return (
    <span className={PICTURE_BLOCK_CLASS} data-upload={upload?.kind ?? UPLOAD.FAILED}>
      <Card
        as={CARD_ELEMENT.SPAN}
        corner={CARD_CORNER.CONTROL}
        padding={CARD_PADDING.FLUSH}
        className={`${PICTURE_FRAME_CLASS} relative`}
      >
        {url === undefined || isVideoDataUrl(url) ? (
          <span className={PICTURE_PENDING_CLASS} />
        ) : (
          <img
            className={
              failed === undefined && upload !== undefined
                ? PICTURE_IMAGE_CLASS
                : `${PICTURE_IMAGE_CLASS} min-h-picture-failed-h min-w-picture-failed-w`
            }
            src={url}
            alt={alt}
            draggable={false}
          />
        )}
        {sending ? (
          <UploadCover
            size={UPLOAD_COVER_SIZE.BLOCK}
            state={UPLOAD_COVER_STATE.UPLOADING}
            name={name}
          />
        ) : (
          <UploadCover
            size={UPLOAD_COVER_SIZE.BLOCK}
            state={UPLOAD_COVER_STATE.FAILED}
            name={name}
            failure={failure}
            onRetry={retry}
            onRemove={onRemove}
          >
            {words}
          </UploadCover>
        )}
      </Card>
    </span>
  );
}

function DescribeField({
  value,
  onSave,
  onClose,
}: {
  value: string;
  onSave: (words: string) => void;
  onClose: () => void;
}): React.JSX.Element {
  const [words, setWords] = useState(value);

  const keep = () => {
    onSave(words.trim());
    onClose();
  };

  return (
    <span className="mx-0 mt-item-gap mb-block-gap grid w-picture-describe">
      <FormField label={TOOL.ALT} optional>
        {(field) => (
          <TextField
            field={field}
            value={words}
            autoFocus
            onChange={setWords}
            onEnter={keep}
            onEscape={onClose}
            onBlur={keep}
          />
        )}
      </FormField>
    </span>
  );
}

interface ToolsLayout {
  readonly worded: boolean;
  readonly above: boolean;
}

function useToolsLayout(column: HTMLElement): ToolsLayout {
  const [layout, setLayout] = useState<ToolsLayout>({ worded: true, above: true });
  useLayoutEffect(() => {
    const scroller = documentScrollerOf(column);

    const measure = () => {
      const box = column.getBoundingClientRect();

      if (box.width <= 0) return;
      const top = column.querySelector(".picture-frame")?.getBoundingClientRect().top ?? box.top;
      const room = top - (scroller?.getBoundingClientRect().top ?? -Infinity);
      const next = { worded: box.width >= TOOLS_WORDED_PX, above: room >= TOOLS_ROOM_PX };
      setLayout((was) => (was.worded === next.worded && was.above === next.above ? was : next));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    scroller?.addEventListener("scroll", measure, { passive: true });

    return () => {
      observer.disconnect();
      scroller?.removeEventListener("scroll", measure);
    };
  }, [column]);

  return layout;
}

function PictureTools({
  column,
  tools,
}: {
  column: HTMLElement;
  tools: readonly PictureTool[];
}): React.JSX.Element {
  const { worded, above } = useToolsLayout(column);

  return (
    <MenuSurface
      as={MENU_SURFACE_ELEMENT.SPAN}
      flow={MENU_SURFACE_FLOW.TOOLBAR}
      className="picture-tools absolute top-0 left-0 z-1 -translate-y-[calc(100%+var(--ui-space-8))] data-[above=false]:top-ui-8 data-[above=false]:left-ui-8 data-[above=false]:translate-none data-[worded=false]:[--ui-fold:folded]"
      role="toolbar"
      aria-label="Picture"
      data-worded={String(worded)}
      data-above={String(above)}
    >
      {tools.map(({ label, icon, run, danger = false }) => (
        <FoldingButton
          key={label}
          label={label}
          icon={icon}
          variant={danger ? BUTTON_VARIANT.DANGER : BUTTON_VARIANT.QUIET}
          onClick={(event) => {
            event.stopPropagation();
            run();
          }}
        />
      ))}
    </MenuSurface>
  );
}

function KeptPicture({
  drawn,
  door,
}: {
  drawn: DrawnPicture;
  door: DescriptionPicturesDoor;
}): React.JSX.Element {
  const { picture, selected, doors } = drawn;
  const named = descriptionAttachmentOf(picture.src);

  const state = usePicture(
    pictureQuery(named?.taskId ?? "", named?.attachmentId ?? "", door.read),
    pictureUnread,
  );

  const [describing, setDescribing] = useState(false);
  const [captioning, setCaptioning] = useState(false);
  const [asked, setAsked] = useState(0);
  const captionField = useRef<HTMLTextAreaElement>(null);
  const own = named?.taskId === door.taskId;
  const ownId = own ? named?.attachmentId : undefined;
  const [comments] = useMediaCommentCounts([ownId]);

  const enlarge = (id: string, withComments: boolean) => {
    doors.leave(PICTURE_LEAVE.UP);
    door.open(id, withComments);
  };

  useLayoutEffect(() => {
    const field = captionField.current;

    if (asked === 0 || field === null) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [asked]);

  const tools: PictureTool[] = [
    {
      label: TOOL.ALT,
      icon: <TextCursorInputIcon aria-hidden="true" />,
      run: () => setDescribing(true),
    },
    {
      label: TOOL.CAPTION,
      icon: <CaptionsIcon aria-hidden="true" />,
      run: () => {
        setCaptioning(true);
        setAsked((was) => was + 1);
      },
    },
    ...(ownId !== undefined
      ? [
          {
            label: TOOL.ENLARGE,
            icon: <Maximize2Icon aria-hidden="true" />,
            run: () => enlarge(ownId, false),
          },
        ]
      : []),
    {
      label: TOOL.DELETE,
      icon: <GLYPH.DELETE />,
      run: doors.remove,
      danger: true,
    },
  ];

  return (
    <span
      className="editor-picture-drawn relative mt-block-gap block w-fit max-w-full"
      data-selected={String(selected)}
    >
      <PictureBlock
        state={named === undefined ? { kind: PICTURE_STATE.MISSING } : state}
        alt={picture.alt}
        caption={undefined}
        openComments={comments?.open}
        unreadComments={comments?.unread}
        onOpenComments={ownId === undefined ? undefined : () => enlarge(ownId, true)}
        captionField={
          picture.title === "" && !captioning ? undefined : (
            <CaptionField
              ref={captionField}
              label={TOOL.CAPTION}
              placeholder={CAPTION_PLACEHOLDER}
              value={picture.title}
              onChange={(words) => {
                setCaptioning(true);
                doors.describe({ title: words });
              }}
              onLeave={(way) => doors.leave(CAPTION_LEFT_TO[way])}
              onEscape={() => doors.leave(PICTURE_LEAVE.UP)}
              onBlur={() => {
                setCaptioning(false);
                const kept = picture.title.trim();

                if (kept !== picture.title) doors.describe({ title: kept });
              }}
            />
          )
        }
      />
      {selected ? <PictureTools column={drawn.element} tools={tools} /> : null}
      {describing ? (
        <DescribeField
          value={picture.alt}
          onSave={(words) => doors.describe({ alt: words })}
          onClose={() => setDescribing(false)}
        />
      ) : null}
    </span>
  );
}

export interface EditorPictures {
  readonly pictures: DescriptionEditorPictures | undefined;
  readonly drawn: ReactNode;
  readonly sending: boolean;
  readonly choose: (() => void) | undefined;
}

export function useEditorPictures(
  taskId: string,
  workspace: string | undefined,
  handle: React.RefObject<DescriptionEditorHandle | undefined>,
): EditorPictures {
  const { mutateAsync: sendKeep } = useMutation(actMutation(ACT_KIND.TASKS_PICTURE_KEEP));
  const queryClient = useQueryClient();
  const door = useDescriptionPicturesDoor();
  const [drawn, setDrawn] = useState<readonly DrawnPicture[]>([]);
  const [uploads, setUploads] = useState<ReadonlyMap<string, Upload>>(new Map());
  const counted = useRef(0);

  const settled = useCallback(
    (upload: string, next: Upload | undefined) =>
      setUploads((was) => {
        const now = new Map(was);

        if (next === undefined) now.delete(upload);
        else now.set(upload, next);

        return now;
      }),
    [],
  );

  const keep = useCallback(
    async (taken: PictureTaken, url: string | undefined) => {
      if (workspace === undefined || url === undefined) return;
      settled(taken.upload, { kind: UPLOAD.SENDING, url });

      const failed = (reason: string) =>
        settled(taken.upload, { kind: UPLOAD.FAILED, url, reason, taken, again: true });

      const kept = await sendKeep({ taskId: taskId, picture: url }).catch(() => undefined);

      if (kept === undefined || "failure" in kept) {
        return failed(keepFailedWords(kept?.failure, url));
      }

      keepPictureRead(queryClient, taskId, kept.id, url);
      handle.current?.settlePicture(
        taken.upload,
        descriptionAttachmentAddress({ taskId, attachmentId: kept.id }, workspace),
      );
      settled(taken.upload, undefined);
    },
    [sendKeep, queryClient, handle, taskId, settled, workspace],
  );

  const begin = useCallback(
    async (taken: PictureTaken) => {
      settled(taken.upload, { kind: UPLOAD.SENDING });

      if ("file" in taken) {
        const encoded = await encodedUrl(taken.file);

        if ("reason" in encoded) {
          return settled(taken.upload, {
            kind: UPLOAD.FAILED,
            reason: encoded.reason,
            taken,
            again: false,
          });
        }

        return keep(taken, encoded.url);
      }

      const named = descriptionAttachmentOf(taken.from);

      const read =
        named === undefined || door === undefined
          ? undefined
          : await queryClient
              .fetchQuery(pictureQuery(named.taskId, named.attachmentId, door.read))
              .catch(() => undefined);

      if (read?.kind !== PICTURE_STATE.READY) {
        return settled(taken.upload, {
          kind: UPLOAD.FAILED,
          reason: UPLOAD_WORDS.NOT_COPIED,
          taken,
          again: true,
        });
      }

      return keep(taken, read.url);
    },
    [door, keep, settled, queryClient],
  );

  const beginning = useRef(begin);
  beginning.current = begin;
  const reading = useRef(door?.read);
  reading.current = door?.read;

  const enlarging = useRef<(picture: PictureNode) => void>(() => undefined);
  enlarging.current = (picture) => {
    const named = descriptionAttachmentOf(picture.src);

    if (door !== undefined && named?.taskId === door.taskId) door.open(named.attachmentId);
  };

  const pictures = useRef<DescriptionEditorPictures | undefined>(undefined);

  if (pictures.current === undefined && workspace !== undefined) {
    pictures.current = {
      draw: (element, picture, doors) => {
        counted.current += 1;
        const key = counted.current;
        let shown = picture;
        setDrawn((was) => [...was, { key, element, picture, doors, selected: false }]);

        return {
          redraw: (next, selected) => {
            shown = next;
            setDrawn((was) =>
              was.map((each) => (each.key === key ? { ...each, picture: next, selected } : each)),
            );
          },
          enlarge: () => enlarging.current(shown),
          undraw: () => setDrawn((was) => was.filter((each) => each.key !== key)),
        };
      },
      take: (taken) => {
        for (const each of taken) beginning.current(each);
      },
      copies: (src) => {
        const named = descriptionAttachmentOf(src);

        return named !== undefined && named.taskId !== taskId;
      },
      copiedAlone: (src, words) => {
        const named = descriptionAttachmentOf(src);
        const reader = reading.current;

        if (named === undefined || reader === undefined) return;

        const url = queryClient
          .fetchQuery(pictureQuery(named.taskId, named.attachmentId, reader))
          .then((read) => {
            if (read.kind !== PICTURE_STATE.READY || !read.url.startsWith("data:image/")) {
              throw new Error("The picture is not one the clipboard takes as a picture.");
            }

            return read.url;
          });

        copyPictureWithWordsThroughShell(words, url).catch(() => undefined);
      },
    };
  }

  const chooser = useFilePicker({
    accept: CHOSEN_TYPES,
    multiple: true,
    onFiles: (files) => handle.current?.insertPictures([...files]),
  });

  const choose = workspace === undefined ? undefined : chooser.open;
  useAppCommand(APP_COMMAND.INSERT_PICTURE, choose);

  const portals = drawn.map((each) =>
    createPortal(
      each.picture.upload === "" ? (
        door === undefined ? null : (
          <KeptPicture drawn={each} door={door} />
        )
      ) : (
        <UploadingPicture
          upload={uploads.get(each.picture.upload)}
          alt={each.picture.alt}
          onRetry={(taken) => beginning.current(taken)}
          onRemove={() => {
            handle.current?.removePicture(each.picture.upload);
            settled(each.picture.upload, undefined);
          }}
        />
      ),
      each.element,
      each.key,
    ),
  );

  return {
    pictures: pictures.current,
    sending: [...uploads.values()].some((upload) => upload.kind === UPLOAD.SENDING),
    choose,
    drawn: (
      <>
        {portals}
        {chooser.input}
      </>
    ),
  };
}
