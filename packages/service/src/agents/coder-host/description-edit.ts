import { posix } from "node:path";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  DESCRIPTION_ATTACHMENT_KEEP,
  type DescriptionAttachmentToKeep,
  keepDescriptionAttachment,
} from "@repo/database/models/description-attachments";
import type { DescriptionWriter } from "@repo/database/models/description-revisions";
import { readTaskHeader } from "@repo/database/models/task-store";
import { workspaceOf } from "@repo/database/models/workspace-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import {
  descriptionAttachmentAddress,
  taskPictureMarkdown,
} from "@repo/features/description-attachment-link";
import {
  DESCRIPTION_ATTACHMENT_BOUNDS,
  isPdfFile,
} from "@repo/features/description-attachment-wire";
import {
  type DescriptionNote,
  descriptionNoteSectionSchema,
  descriptionNotesSchema,
  NOTE_KIND,
  NOTE_MISS,
  type NoteMiss,
  readNotes,
} from "@repo/features/description-notes";
import { placeholderLinksIn } from "@repo/features/mention-link";
import { PICTURE_BOUNDS } from "@repo/features/picture-wire";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import { trimmedText } from "@repo/features/text-schema";
import { MAX_MEDIA_FILE_BYTES } from "@repo/features/video-signature";
import { isWireArray } from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Data, Effect, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { ACTION_RESULT_STATUS, EXCESS_KEYS, isRecord, type UnparsedWireValue } from "../../core.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { type AttachmentUploads, withAttachmentUploads } from "../../storage/attachment-uploads.js";
import { type BlobStoreFailure, isBlobStoreUnconfigured } from "../../storage/blob-store.js";
import {
  DESCRIPTION_SAVE_REFUSAL,
  DESCRIPTION_SAVE_STATUS,
  type DescriptionBinding,
  type DescriptionNoteAuthor,
  saveNotes,
} from "../../tasks/description-notes.js";
import { placeholderLinksWords } from "../link-rule.js";
import { TASK_REF_INPUT, TASK_REF_WORDS } from "../task-ref.js";

import { type InboxSandboxDoor, storeSandboxBodyFile } from "./inbox-image.js";

const DESCRIPTION_EDIT = {
  MAX_NOTES_PER_TURN: 40,
  MAX_PICTURES_PER_CALL: 4,
  MAX_PATH_CHARS: 1_024,
  MAX_ALT_CHARS: 300,
  MAX_CAPTION_CHARS: 200,
} as const;

const MAX_PDF_MB = (AGENT_BOUNDS.MAX_PDF_BYTES / 1_000_000).toFixed(1);

const pictureSchema = Schema.Struct({
  section: describeWire(
    descriptionNoteSectionSchema,
    "The heading the picture goes under, as a note's section names it.",
  ),
  path: describeWire(
    trimmedText(DESCRIPTION_EDIT.MAX_PATH_CHARS),
    "The picture's file in your sandbox, such as a screenshot you took, a recording you made of " +
      `a flow, or a sound clip you made, relative to your working folder or absolute: a PNG, JPEG, or WebP of at most ${PICTURE_BOUNDS.MAX_BYTES / 1_000_000} MB, ` +
      `a WebM or MP4 video or a WAV, MP3, M4A, AAC, or Ogg sound clip of at most ${MAX_MEDIA_FILE_BYTES / 1_000_000} MB, which the description plays, ` +
      `or a PDF of at most ${MAX_PDF_MB} MB, which it keeps as a file under the file's own name.`,
  ),
  alt: describeWire(
    trimmedText(DESCRIPTION_EDIT.MAX_ALT_CHARS),
    "What the picture shows, in a sentence: the words read in its place by anyone who cannot see it, models included.",
  ),
  caption: Schema.optionalKey(
    describeWire(trimmedText(DESCRIPTION_EDIT.MAX_CAPTION_CHARS), "A short line shown under it."),
  ),
});

type TaskPicture = typeof pictureSchema.Type;

const picturesSchema = Schema.Array(pictureSchema).check(
  Schema.isMaxLength(DESCRIPTION_EDIT.MAX_PICTURES_PER_CALL),
);

const readPictures = readEither(picturesSchema);

const editedTaskSchema = Schema.Struct({ taskId: TASK_REF_INPUT });

const readEditedTask = readEither(editedTaskSchema, { excess: EXCESS_KEYS.DROP });

const EDIT_DESCRIPTION_INPUT = Schema.Struct({
  taskId: describeWire(
    TASK_REF_INPUT,
    `The task whose description to edit, your own or another of your workspace, by ${TASK_REF_WORDS}.`,
  ),
  ...descriptionNotesSchema.fields,
  pictures: Schema.optionalKey(
    describeWire(
      picturesSchema,
      "Pictures to add, each at the end of its section, after the notes are taken.",
    ),
  ),
});

export const EDIT_DESCRIPTION_TOOL = {
  name: AGENT_TOOL.EDIT_DESCRIPTION,
  description:
    "Take notes on the description of a task of your workspace, your own or another, which " +
    `${AGENT_TOOL.READ_TASK} reads first, as its notetaker does: add a point under a heading, or replace ` +
    "text copied exactly from it, headings and whole sections included, with what it becomes, or with " +
    "nothing to delete it; a note may open headings of its own, to rename, split, merge, move, or drop sections. " +
    "Write a file, a pull request, or an issue a note names as a mention, such as " +
    "[@store.ts](https://github.com/<owner>/<name>/blob/HEAD/<path>). " +
    "Add a picture, such as a screenshot of what you built, or a PDF you wrote, by its file in your sandbox under pictures. " +
    "Every save is recorded in the description as yours, and you do not wait for an answer. A call's notes and pictures land together " +
    "or not at all: where one names text or a heading the description does not hold exactly once, " +
    "nothing is saved and the call answers the description as it stands, to retry from. " +
    `A turn may take at most ${DESCRIPTION_EDIT.MAX_NOTES_PER_TURN} notes across all its calls, each picture one: ` +
    "batch your edits into fewer, larger replacements, such as one replace of a whole section rather than one per line.",
  inputSchema: EDIT_DESCRIPTION_INPUT,
} as const;

export const DESCRIPTION_EDIT_REFUSAL = {
  UNREADABLE: "Not saved: the notes do not read under the notes' schema.",
  TOO_MANY: `Not saved: a turn may take at most ${DESCRIPTION_EDIT.MAX_NOTES_PER_TURN} notes on the description. Go on, and name what you would have noted in your message.`,
  UNAVAILABLE: "Not saved: the service could not reach its store.",
  UNCONFIGURED:
    "Not saved: file storage is not configured on this server, so no picture or file can be added. Do not retry with pictures; save the notes without them.",
  NO_TASK_NAMED: `Not saved: name the task whose description to edit as taskId, by ${TASK_REF_WORDS}.`,
  NO_TASK: `Not saved: no task of your workspace has that id; ${AGENT_TOOL.LIST_TASKS} names them.`,
  NO_TURN:
    "Not saved: your turn is not recorded yet, so its notes cannot be counted. Try again in a moment.",
  TOO_MANY_PICTURES: `Not saved: the description holds ${DESCRIPTION_ATTACHMENT_BOUNDS.MAX_PER_DESCRIPTION} pictures, as many as a description may. Leave the pictures out.`,
  TASK_GONE:
    "Not saved: this task no longer exists, so no picture can be added to its description.",
} as const;

const MISSED_FIND_CHARS = 200;

const TASK_PICTURE_FILE_REFUSAL = {
  NO_FILE: "Not saved: a picture names no file in your sandbox:",
  NOT_IMAGE:
    "Not saved: a picture names a file that is not a PNG, JPEG, or WebP image, a WebM or H.264 MP4 video that states its size, a WAV, MP3, M4A, AAC, or Ogg sound clip, or a PDF:",
  TOO_LARGE: `Not saved: a picture names an image larger than ${PICTURE_BOUNDS.MAX_BYTES / 1_000_000} MB, a video or a sound clip larger than ${MAX_MEDIA_FILE_BYTES / 1_000_000} MB, or a PDF larger than ${MAX_PDF_MB} MB; take it smaller, or at one screen scale, or record a shorter flow or clip:`,
  UNREADABLE: "Not saved: a picture's file could not be read from your sandbox:",
} as const;

export function editedTaskOf(input: UnparsedWireValue): string | undefined {
  const read = readEditedTask(input);

  return Result.isSuccess(read) ? read.success.taskId : undefined;
}

function notesOf(input: UnparsedWireValue): readonly DescriptionNote[] | undefined {
  if (!isRecord(input) || !isWireArray(input.notes)) return undefined;
  const { notes, unread } = readNotes(input);

  return unread > 0 ? undefined : notes;
}

function picturesOf(input: UnparsedWireValue): readonly TaskPicture[] | undefined {
  if (!isRecord(input)) return undefined;

  if (input.pictures === undefined) return [];
  const read = readPictures(input.pictures);

  return Result.isSuccess(read) ? read.success : undefined;
}

export function requestedNotes(input: UnparsedWireValue): number {
  return (notesOf(input)?.length ?? 0) + (picturesOf(input)?.length ?? 0);
}

export type DescriptionEditResult =
  | { readonly status: typeof ACTION_RESULT_STATUS.ACCEPTED; readonly taken: number }
  | {
      readonly status: typeof ACTION_RESULT_STATUS.REJECTED;
      readonly reason: string;
      readonly missed?: string;
      readonly current?: string;
    };

export function descriptionEditRejected(reason: string): DescriptionEditResult {
  return refused(reason);
}

function refused(
  reason: string,
): Extract<DescriptionEditResult, { status: typeof ACTION_RESULT_STATUS.REJECTED }> {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

function missWords(why: NoteMiss): string {
  switch (why.kind) {
    case NOTE_MISS.NOWHERE:
      return "names text that stands nowhere in the description; it may have changed since you read it, so copy the words from current";
    case NOTE_MISS.REPEATED:
      return `names text that stands ${why.times} times in the description; name a longer phrase that stands once`;
    case NOTE_MISS.HEADING_REPEATED:
      return `names a heading that stands over ${why.times} sections, so a point added there could land in the wrong one; add under another heading, or first rename one of them with a replace naming that heading and the words under it`;
    case NOTE_MISS.DROPS_MENTION:
      return "would drop or break a mention, a link whose words start with @; keep each mention it touches whole in its text, or strike the mention's whole line with an empty text";
    case NOTE_MISS.DROPS_PICTURE:
      return "would drop or break a picture; keep each picture it touches whole in its text, or strike the picture's whole line with an empty text";
  }
}

function conflictReason(why: NoteMiss): string {
  return `Not saved: none of this call's notes was taken, because the note in missed ${missWords(why)}. The description as it stands is in current; retry from it.`;
}

function missedNote(note: DescriptionNote): string {
  if (note.kind === NOTE_KIND.ADD) return `${note.kind} under ${note.section}`;

  const find =
    note.find.length > MISSED_FIND_CHARS ? `${note.find.slice(0, MISSED_FIND_CHARS)}…` : note.find;

  return `${note.kind} ${find}`;
}

interface PictureRead {
  readonly picture: TaskPicture;
  readonly file: DescriptionAttachmentToKeep;
  readonly name: string;
}

function readPictureFiles(
  pictures: readonly TaskPicture[],
  sandbox: InboxSandboxDoor,
): Effect.Effect<
  Result.Result<readonly PictureRead[], string>,
  BlobStoreFailure,
  AttachmentUploads
> {
  return Effect.gen(function* () {
    const read: PictureRead[] = [];

    for (const picture of pictures) {
      const { path } = picture;

      const file = yield* storeSandboxBodyFile(sandbox, path, TASK_PICTURE_FILE_REFUSAL);

      if (Result.isFailure(file)) return Result.fail(file.failure);
      const { contentType, stored } = file.success;

      read.push({ picture, file: { contentType, stored }, name: posix.basename(path) || path });
    }

    return Result.succeed(read);
  });
}

interface PicturesRead {
  readonly slug: string;
  readonly files: readonly PictureRead[];
}

const NO_PICTURES: PicturesRead = { slug: "", files: [] };

class EditRefused extends Data.TaggedError("EditRefused")<{
  readonly refusal: Extract<
    DescriptionEditResult,
    { status: typeof ACTION_RESULT_STATUS.REJECTED }
  >;
}> {}

function picturesInSandbox(
  binding: DescriptionBinding,
  pictures: readonly TaskPicture[],
  sandbox: InboxSandboxDoor,
): Effect.Effect<
  Result.Result<PicturesRead, string>,
  StoreFailure | BlobStoreFailure,
  DatabaseServices | AttachmentUploads
> {
  if (pictures.length === 0) return Effect.succeed(Result.succeed(NO_PICTURES));

  return Effect.gen(function* () {
    const stored = yield* readTaskHeader(yield* memberDb(binding.userId), binding.taskId);

    if (Option.isNone(stored)) return Result.fail(DESCRIPTION_SAVE_REFUSAL.NO_TASK);
    const task = stored.value;
    const workspace = yield* workspaceOf(binding.userId, task.workspaceId);
    const slug = Option.getOrUndefined(workspace)?.slug ?? task.workspaceId;
    const files = yield* readPictureFiles(pictures, sandbox);

    if (Result.isFailure(files)) return Result.fail(files.failure);

    return Result.succeed({ slug, files: files.success });
  });
}

function keptAsNotes(
  binding: DescriptionBinding,
  read: PicturesRead,
): Effect.Effect<readonly DescriptionNote[], EditRefused | StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const notes: DescriptionNote[] = [];

    for (const { picture, file, name } of read.files) {
      const kept = yield* keepDescriptionAttachment(
        yield* memberDb(binding.userId),
        binding.taskId,
        file,
      );

      if (kept.status === DESCRIPTION_ATTACHMENT_KEEP.TOO_MANY) {
        return yield* new EditRefused({
          refusal: refused(DESCRIPTION_EDIT_REFUSAL.TOO_MANY_PICTURES),
        });
      }

      if (kept.status === DESCRIPTION_ATTACHMENT_KEEP.NO_TASK) {
        return yield* new EditRefused({ refusal: refused(DESCRIPTION_EDIT_REFUSAL.TASK_GONE) });
      }

      const address = descriptionAttachmentAddress(
        { taskId: binding.taskId, attachmentId: kept.id },
        read.slug,
      );

      notes.push({
        kind: NOTE_KIND.ADD,
        section: picture.section,
        text: taskPictureMarkdown(address, isPdfFile(file) ? name : picture.alt, picture.caption),
      });
    }

    return notes;
  });
}

function savedEdit(
  binding: DescriptionBinding,
  writer: DescriptionWriter,
  notes: readonly DescriptionNote[],
  read: PicturesRead,
): Effect.Effect<DescriptionEditResult, never, DatabaseServices> {
  const saved = Effect.gen(function* () {
    const all = [...notes, ...(yield* keptAsNotes(binding, read))];
    const save = yield* saveNotes(binding, all, writer);

    if (save.status === DESCRIPTION_SAVE_STATUS.CONFLICT) {
      const refusal = {
        ...refused(conflictReason(save.why)),
        missed: missedNote(save.missed),
        current: save.current,
      };

      return yield* new EditRefused({ refusal });
    }

    if (save.status !== DESCRIPTION_SAVE_STATUS.SAVED) {
      return yield* new EditRefused({ refusal: refused(save.detail ?? save.reason) });
    }

    return {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      taken: all.length,
    } satisfies DescriptionEditResult;
  });

  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(saved)).pipe(
    Effect.catchTag("EditRefused", ({ refusal }) => Effect.succeed(refusal)),
    Effect.tapError(logStoreFailure),
    Effect.catch(() =>
      Effect.succeed(descriptionEditRejected(DESCRIPTION_EDIT_REFUSAL.UNAVAILABLE)),
    ),
  );
}

export function recordDescriptionEdit(
  binding: DescriptionBinding,
  author: DescriptionNoteAuthor,
  input: UnparsedWireValue,
  takenInTurn: number,
  sandbox: InboxSandboxDoor,
): Effect.Effect<DescriptionEditResult, never, DatabaseServices> {
  const notes = notesOf(input);
  const pictures = picturesOf(input);

  if (notes === undefined || pictures === undefined) {
    return Effect.succeed(descriptionEditRejected(DESCRIPTION_EDIT_REFUSAL.UNREADABLE));
  }

  if (takenInTurn + notes.length + pictures.length > DESCRIPTION_EDIT.MAX_NOTES_PER_TURN) {
    return Effect.succeed(descriptionEditRejected(DESCRIPTION_EDIT_REFUSAL.TOO_MANY));
  }

  const unread = notes.flatMap((note) => placeholderLinksIn(note.text));

  if (unread.length > 0) {
    return Effect.succeed(descriptionEditRejected(`Not saved: ${placeholderLinksWords(unread)}`));
  }

  const writer = { actor: DESCRIPTION_ACTOR.AGENT, agentId: author.agentId } as const;

  return Effect.gen(function* () {
    const read = yield* picturesInSandbox(binding, pictures, sandbox);

    if (Result.isFailure(read)) return descriptionEditRejected(read.failure);

    return yield* savedEdit(binding, writer, notes, read.success);
  }).pipe(
    withAttachmentUploads,
    Effect.tapError(logStoreFailure),
    Effect.catch((failure) =>
      Effect.succeed(
        descriptionEditRejected(
          isBlobStoreUnconfigured(failure)
            ? DESCRIPTION_EDIT_REFUSAL.UNCONFIGURED
            : DESCRIPTION_EDIT_REFUSAL.UNAVAILABLE,
        ),
      ),
    ),
  );
}

export function recordMemberDescriptionNotes(
  binding: DescriptionBinding,
  input: UnparsedWireValue,
): Effect.Effect<DescriptionEditResult, never, DatabaseServices> {
  const notes = notesOf(input);

  if (notes === undefined)
    return Effect.succeed(descriptionEditRejected(DESCRIPTION_EDIT_REFUSAL.UNREADABLE));

  return savedEdit(binding, { actor: DESCRIPTION_ACTOR.DEVELOPER }, notes, NO_PICTURES);
}
