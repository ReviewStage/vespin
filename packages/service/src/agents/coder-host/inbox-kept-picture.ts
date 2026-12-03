import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { AttachmentBody } from "@repo/database/models/attachment-body";
import {
  readOwnConversationPicture,
  readShownAgentPicture,
} from "@repo/database/models/conversation-pictures";
import { readWorkspaceDescriptionAttachment } from "@repo/database/models/description-attachments";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  type DescriptionAttachmentRef,
  descriptionAttachmentOf,
} from "@repo/features/description-attachment-link";
import {
  INBOX_PICTURE_IN_WORDS,
  inboxPictureDestination,
} from "@repo/features/inbox-attachment-link";
import { INBOX_FILE_TYPE } from "@repo/features/inbox-wire";
import { insideCode } from "@repo/features/mention-link";
import { isLowercaseUuid } from "@repo/wire";
import { Effect, Option, Result } from "effect";
import type { InboxBodyPicture } from "../../inbox/inbox-store.js";
import { attachmentBytes } from "../../storage/attachment-bytes.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";

/**
 * inbox-kept-picture.ts -- a picture a post draws from what is already kept in its workspace rather than from the poster's sandbox: one an agent showed with `show_media`, by the id that call answered, or one of a task's description, by its address.
 *
 * A Manager's agents take their screenshots in sandboxes of their own,
 * which no path of the Manager's reaches. So a post may draw a picture
 * as `![alt](<id> "caption")`, the id an agent's `show_media` answered,
 * which the agent hands its Manager in a message, or as
 * `![alt](<address> "caption")`, a description picture's address as
 * `read_task` writes it. Either is copied into the thread as the
 * message's own file: kept beside the message and deleted with it, as a
 * picture read from a sandbox is.
 *
 * Each is read as the poster's account, and only in the poster's
 * workspace: a transcript's picture where an agent the account may read
 * showed it with `show_media` (`readShownAgentPicture`), so a browser's
 * screenshot, a Mac's window, or a file a line handed an agent, each kept
 * on terms of its own, is none to copy; a description's where the account
 * reaches the task (`readWorkspaceDescriptionAttachment`). Anything else
 * is refused in one sentence alike, so a refusal never says that a
 * picture stands where the poster cannot read it. A description's PDF is
 * refused by name, since a post draws a picture where its words name it
 * and a PDF is no picture. A Manager's chat message without an ask is the
 * one exception (`readOwnPicture`): its copy is kept beside the Manager's
 * own transcript, so any picture already kept there, its computer tool's
 * window or its browser's screenshot among them, is copied, since that
 * reaches no one its transcript does not. Note that a copy is held to no bound of its
 * own, because `show_media` and a description hold a picture, a
 * recording, and a clip to the bounds a thread's message holds them to.
 */

/** Why a kept picture was not copied, in the words the model reads; each is followed by what the post named. */
export const KEPT_PICTURE_REFUSAL = {
  UNREACHED: `Not posted: a picture names no picture you may read that an agent of your workspace showed with ${AGENT_TOOL.SHOW_MEDIA}, by the id it answered, nor one of a task's description, by its address:`,
  PDF: "Not posted: a picture names a description's PDF, which a post does not copy; draw a picture, a recording, or a sound clip:",
} as const;

/** Where a kept picture a post names stands: beside an agent's transcript, or in a task's description. */
type KeptSource = { readonly shown: string } | { readonly description: DescriptionAttachmentRef };

/** The kept picture a post's destination names; nothing for a path in the sandbox. */
function keptSourceOf(destination: string): KeptSource | undefined {
  if (isLowercaseUuid(destination)) return { shown: destination };
  const description = descriptionAttachmentOf(destination);

  return description === undefined ? undefined : { description };
}

/**
 * The description pictures' addresses a post's words draw, in the order
 * first drawn, each once; a picture in code is none. Note that an id a
 * post draws names no scheme, so it stands among the sandbox's paths
 * (`inboxSandboxPicturePaths`) and is not read here.
 */
export function keptAddressesIn(text: string): readonly string[] {
  const addresses = new Set<string>();

  for (const match of text.matchAll(INBOX_PICTURE_IN_WORDS)) {
    const destination = inboxPictureDestination(match[2] ?? "");

    if (insideCode(text, match.index) || descriptionAttachmentOf(destination) === undefined) {
      continue;
    }

    addresses.add(destination);
  }

  return [...addresses];
}

/** The file a kept row copies: its type, where its bytes stand, and where its phone copy stands, where it keeps one. */
interface KeptFile {
  readonly contentType: InboxBodyPicture["contentType"];
  readonly body: AttachmentBody;
  readonly phone: AttachmentBody | undefined;
}

/**
 * The kept file's bytes and its phone copy's, read wherever the row keeps
 * them; nothing where the store no longer holds the file's own, and no
 * phone copy where it no longer holds that, which a phone then falls back
 * from. Note that the copy
 * is handed its bytes rather than the row's key, because a row's delete
 * removes the objects under its keys, so two rows may never share one: the
 * copy is kept as its writer keeps any new file, under its own id.
 */
function keptBytesOf(
  file: KeptFile,
): Effect.Effect<
  Option.Option<{ readonly bytes: Uint8Array; readonly mp4Bytes: Uint8Array | undefined }>,
  BlobStoreFailure
> {
  return Effect.gen(function* () {
    const bytes = yield* attachmentBytes(file.body);

    if (Option.isNone(bytes)) return Option.none();

    if (file.phone === undefined) return Option.some({ bytes: bytes.value, mp4Bytes: undefined });
    const mp4Bytes = yield* attachmentBytes(file.phone);

    return Option.some({ bytes: bytes.value, mp4Bytes: Option.getOrUndefined(mp4Bytes) });
  });
}

/** The kept row under the source, as the poster may read it; nothing where it may not. */
function keptFileOf(
  poster: { readonly userId: string; readonly organizationId: string },
  source: KeptSource,
): Effect.Effect<Option.Option<KeptFile>, StoreFailure, DatabaseServices> {
  if ("shown" in source) return readShownAgentPicture(poster, source.shown);

  return readWorkspaceDescriptionAttachment(poster, source.description);
}

/**
 * The kept picture a post's destination names, copied as the post keeps a
 * file it read from its sandbox, under the destination as written and
 * named by the id it is kept under; or the one sentence refusing it.
 * Nothing where the destination names no kept picture, which is then a
 * path in the sandbox.
 */
export function readKeptPicture(
  poster: { readonly userId: string; readonly organizationId: string },
  destination: string,
): Effect.Effect<
  Result.Result<InboxBodyPicture, string> | undefined,
  StoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  const source = keptSourceOf(destination);

  if (source === undefined) return Effect.succeed(undefined);
  const id = "shown" in source ? source.shown : source.description.attachmentId;
  const unreached = Result.fail(`${KEPT_PICTURE_REFUSAL.UNREACHED} ${destination}`);

  return Effect.gen(function* () {
    const found = yield* keptFileOf(poster, source);

    if (Option.isNone(found)) return unreached;
    const { contentType } = found.value;

    if (contentType === INBOX_FILE_TYPE.PDF) {
      return Result.fail(`${KEPT_PICTURE_REFUSAL.PDF} ${destination}`);
    }

    const read = yield* keptBytesOf(found.value);

    if (Option.isNone(read)) return unreached;

    return Result.succeed({
      path: destination,
      name: id,
      contentType,
      bytes: read.value.bytes,
      mp4Bytes: read.value.mp4Bytes,
    });
  });
}

/**
 * A picture already kept beside the poster's own transcript under the id
 * its destination spells, whatever kept it, as a copy kept beside that same
 * transcript reads it: for a Manager's chat message alone, whose copy
 * stays on the terms its transcript keeps the picture on
 * (`readOwnConversationPicture`). Nothing where the destination names no
 * such picture, which is then read as any post reads it.
 */
export function readOwnPicture(
  poster: { readonly conversationId: string },
  destination: string,
): Effect.Effect<InboxBodyPicture | undefined, StoreFailure | BlobStoreFailure, DatabaseServices> {
  if (!isLowercaseUuid(destination)) return Effect.succeed(undefined);

  return Effect.gen(function* () {
    const found = yield* readOwnConversationPicture(poster.conversationId, destination);

    if (Option.isNone(found)) return undefined;
    const read = yield* keptBytesOf(found.value);

    if (Option.isNone(read)) return undefined;

    return {
      path: destination,
      name: destination,
      contentType: found.value.contentType,
      bytes: read.value.bytes,
      mp4Bytes: read.value.mp4Bytes,
    };
  });
}
