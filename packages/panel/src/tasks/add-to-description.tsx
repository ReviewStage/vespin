import {
  type PictureAddition,
  taskPictureLine,
  withoutPictureLine,
  withPictureLine,
} from "@repo/features/agent-pictures-model";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import { PRODUCT_ATTACHMENT_KIND } from "@repo/features/analytics";
import { ATTACHMENT_VIEW, attachmentView, type FileChip } from "@repo/features/attachment-model";
import { descriptionAttachmentAddress } from "@repo/features/description-attachment-link";
import { startsLikePdf } from "@repo/features/media-signature";
import { formatBytes } from "@repo/features/number-format";
import { PICTURE_BOUNDS } from "@repo/features/picture-wire";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  PICTURE_KEEP_FAILURE,
  TASK_CALL_FAILURE,
  type TasksEditAnswer,
} from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { STATUS_TONE } from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Predicate } from "effect";
import { ImagePlusIcon } from "lucide-react";
import { useMemo } from "react";
import { type ActResult, type ActVariables, unreachedAs } from "../act.js";
import { actMutation } from "../act-mutations.js";
import { countAttachmentTooLarge } from "../attachment-too-large.js";
import { encodeImage } from "../feedback-images.js";
import { isAudioDataUrl, isVideoDataUrl } from "../media-data-url.js";
import { keepPictureRead } from "../picture-query.js";
import { useWorkingToast } from "../toast.js";
import { pressWrite, type UndoWrite } from "../undo-stack.js";
import type { ViewerAction } from "./attachment-viewer.js";
import { useTaskMentions } from "./task-mentions-context.js";

const ADD_LABEL = "Add to description";

const ADD_WORDS = {
  ADDING: "Adding to the description…",
  ADDED: "Added to the description",
  NOT_A_PICTURE: "This picture could not be added to the description.",
  NOT_A_PDF: "This PDF could not be added to the description.",
  PDF_TOO_LARGE: `This PDF is over ${formatBytes(AGENT_BOUNDS.MAX_PDF_BYTES)}, too large to add to the description.`,
  VIDEO_TOO_LARGE: `This video is over ${String(PICTURE_BOUNDS.MAX_SENT_VIDEO_BYTES / 1_000_000)} MB, too large to add to the description from here.`,
  CLIP_TOO_LARGE: `This sound clip is over ${String(PICTURE_BOUNDS.MAX_SENT_VIDEO_BYTES / 1_000_000)} MB, too large to add to the description from here.`,
  TOO_MANY: "This description already holds as many pictures as it can.",
  NOT_SAVED: "Couldn't save the description.",
  NOT_UNDONE: "The description changed since, so the picture stays in it.",
} as const;

const EDIT_TRIES = 3;

function fileOf(chip: FileChip): File {
  const base64 = chip.url.slice(chip.url.indexOf(",") + 1);
  const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));

  return new File([bytes], chip.name, { type: chip.mediaType });
}

const KEEP_FAILED_WORDS = {
  [PICTURE_KEEP_FAILURE.TOO_MANY]: ADD_WORDS.TOO_MANY,
  [PICTURE_KEEP_FAILURE.NOT_FOUND]: ADD_WORDS.NOT_SAVED,
  [PICTURE_KEEP_FAILURE.UNANSWERED]: ADD_WORDS.NOT_SAVED,
} as const;

async function keptUrlOf(chip: FileChip): Promise<{ url: string } | { refused: string }> {
  if (attachmentView(chip) === ATTACHMENT_VIEW.PDF) {
    const file = fileOf(chip);

    if (file.size > AGENT_BOUNDS.MAX_PDF_BYTES) {
      countAttachmentTooLarge(PRODUCT_ATTACHMENT_KIND.PDF, file.size);

      return { refused: ADD_WORDS.PDF_TOO_LARGE };
    }

    const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());

    return startsLikePdf(head) ? { url: chip.url } : { refused: ADD_WORDS.NOT_A_PDF };
  }

  if (isVideoDataUrl(chip.url) || isAudioDataUrl(chip.url)) {
    const { size } = fileOf(chip);

    if (size <= PICTURE_BOUNDS.MAX_SENT_VIDEO_BYTES) return { url: chip.url };
    const video = isVideoDataUrl(chip.url);
    countAttachmentTooLarge(
      video ? PRODUCT_ATTACHMENT_KIND.VIDEO : PRODUCT_ATTACHMENT_KIND.AUDIO,
      size,
    );

    return { refused: video ? ADD_WORDS.VIDEO_TOO_LARGE : ADD_WORDS.CLIP_TOO_LARGE };
  }

  const read = await encodeImage(fileOf(chip), PICTURE_BOUNDS.MAX_BYTES);

  if ("unreadable" in read) return { refused: read.unreadable ?? ADD_WORDS.NOT_A_PICTURE };

  return { url: `data:${read.image.mediaType};base64,${read.image.base64}` };
}

function wordsOf(chip: FileChip): string {
  if (attachmentView(chip) === ATTACHMENT_VIEW.PDF) return chip.name;
  const dot = chip.name.lastIndexOf(".");

  return dot > 0 ? chip.name.slice(0, dot) : chip.name;
}

async function edited(
  save: (base: string, value: string) => Promise<TasksEditAnswer>,
  change: (text: string) => string | undefined,
  known: string,
): Promise<string | { readonly refused: unknown }> {
  let base = known;

  for (let tried = 0; tried < EDIT_TRIES; tried += 1) {
    const value = change(base);

    if (value === undefined) return { refused: FAILURE_CONDITION.NOT_KEPT };
    const answer = await save(base, value);

    if ("saved" in answer) return value;

    if (!("conflict" in answer)) return { refused: answer };
    base = answer.conflict.current;
  }

  return { refused: FAILURE_CONDITION.CONFLICT };
}

interface KnownText {
  text: string;
  added: string;
}

interface PictureLine {
  readonly taskId: string;
  readonly line: string;
  readonly known: KnownText;
}

type PictureAnswer =
  | { readonly saved: string }
  | { readonly refused: unknown; readonly words: string };

function saver(
  send: (
    variables: ActVariables<typeof ACT_KIND.TASKS_EDIT>,
  ) => Promise<ActResult<typeof ACT_KIND.TASKS_EDIT>>,
  taskId: string,
): (base: string, value: string) => Promise<TasksEditAnswer> {
  return (base, value) =>
    send({ taskId, edit: { description: { base, value } } }).catch(
      unreachedAs(TASK_CALL_FAILURE.UNANSWERED),
    );
}

async function lineEdited(
  send: Parameters<typeof saver>[0],
  { taskId, known }: PictureLine,
  change: (text: string) => PictureAddition | undefined,
  words: string,
): Promise<PictureAnswer> {
  let written: PictureAddition | undefined;

  const saved = await edited(
    saver(send, taskId),
    (text) => {
      written = change(text);

      return written?.text;
    },
    known.text,
  );

  if (!Predicate.isString(saved)) return { refused: saved.refused, words };
  known.text = saved;

  if (written !== undefined) known.added = written.added;

  return { saved };
}

function lineStands(text: string, { known }: PictureLine): boolean {
  return withoutPictureLine(text, known.added) !== undefined;
}

const PICTURE_ADD = {
  words: ADD_WORDS.ADDED,
  kind: ACT_KIND.TASKS_EDIT,
  read: (_text, asked) => asked,
  act: (send, change) =>
    lineEdited(send, change, (text) => withPictureLine(text, change.line), ADD_WORDS.NOT_SAVED),
  undo: (send, change) =>
    lineEdited(
      send,
      change,
      (text) => {
        const without = withoutPictureLine(text, change.known.added);

        return without === undefined ? undefined : { text: without, added: change.known.added };
      },
      ADD_WORDS.NOT_UNDONE,
    ),
  holds: lineStands,
  undone: (text, change) => !lineStands(text, change),
  refused: (answer) => ("words" in answer ? answer.words : undefined),
  surface: FAILURE_SURFACE.DESCRIPTION_ADD,
  about: ({ taskId }) => ({ taskId }),
  cause: (answer) => ("refused" in answer ? answer.refused : answer),
} satisfies UndoWrite<string, PictureLine, PictureLine, typeof ACT_KIND.TASKS_EDIT, PictureAnswer>;

export function useAddToDescription(): ViewerAction | undefined {
  const page = useTaskMentions();

  const { mutateAsync: sendEdit } = useMutation(actMutation(ACT_KIND.TASKS_EDIT));
  const { mutateAsync: sendKeep } = useMutation(actMutation(ACT_KIND.TASKS_PICTURE_KEEP));
  const queryClient = useQueryClient();
  const working = useWorkingToast();

  return useMemo(() => {
    const taskId = page?.holder?.taskId;

    if (page === undefined || taskId === undefined || page.workspace === "") {
      return undefined;
    }

    const { workspace } = page;

    const add = async (chip: FileChip) => {
      const settle = working(ADD_WORDS.ADDING);

      const failed = (words: string, cause: unknown, refused?: true) =>
        settle({
          words,
          tone: STATUS_TONE.DANGER,
          failure: {
            surface: FAILURE_SURFACE.DESCRIPTION_ADD,
            cause,
            about: { taskId },
            ...(refused !== undefined && { refused }),
          },
        });

      const keeping = await keptUrlOf(chip);

      if ("refused" in keeping) return failed(keeping.refused, keeping.refused, true);
      const { url } = keeping;

      const kept = await sendKeep({ taskId: taskId, picture: url }).catch(
        unreachedAs(PICTURE_KEEP_FAILURE.UNANSWERED),
      );

      if ("failure" in kept) return failed(KEEP_FAILED_WORDS[kept.failure], kept);
      keepPictureRead(queryClient, taskId, kept.id, url);

      const address = descriptionAttachmentAddress(
        { taskId: taskId, attachmentId: kept.id },
        workspace,
      );

      const line = taskPictureLine(wordsOf(chip), address);
      const known: KnownText = { text: page.text(), added: "" };
      await pressWrite(
        PICTURE_ADD,
        { rows: () => known.text, send: sendEdit },
        { taskId, line, known },
        settle,
      );
    };

    return {
      label: ADD_LABEL,
      icon: <ImagePlusIcon aria-hidden="true" />,
      onPress: (chip: FileChip) => void add(chip),
    };
  }, [sendEdit, sendKeep, queryClient, page, working]);
}
