/**
 * chat-picture-backfill.ts -- a one-off pass that carries the pictures a Manager's chat messages drew in their words, before each message carried them as its files, onto those messages as their files.
 *
 * A Manager's message without an ask once kept `![alt](<id or address>)`
 * in its words with no files of its own, which no client draws as a
 * picture. Each call reads every Manager message still in that shape, and
 * every picture its words draw, through the same reader a message sent
 * now reads them by (`readKeptPicture`), so the same check holds: an agent
 * of the Manager's workspace the Manager's account may read showed it with
 * `show_media`, or the Manager's account reaches the description it stands
 * in. A sandbox path is never read, since the sandbox is long gone, and a
 * picture that does not read stays in the words as written.
 *
 * A call only counts unless its address says `?write=1`, so one whose
 * address lost its query writes nothing. A writing call changes at most
 * `ROWS_PER_CALL` messages that have a picture to carry, passing over one
 * it fails to change, so that one never holds back the rest: it keeps each one
 * beside the Manager's transcript as a message sent now keeps them
 * (`chatAttachmentsOf`), then writes the message's files and its words in
 * one statement, the words losing exactly the pictures now carried and
 * nothing else, and only where the message still carries no files, so a
 * call run again changes nothing twice. Its log line and its answer carry
 * ids and counts alone, never words, alt text, or a caption.
 */

import { Database } from "@repo/database/core/query";
import { agentTable } from "@repo/database/schemas/agent";
import { managerChatMessage } from "@repo/database/schemas/manager-chat-message";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { inboxSandboxPicturePaths, withoutPictures } from "@repo/features/inbox-attachment-link";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { and, asc, eq, sql } from "drizzle-orm";
import { Effect, Result } from "effect";
import { keptAddressesIn, readKeptPicture } from "../agents/coder-host/inbox-kept-picture.js";
import { chatAttachmentsOf } from "../agents/coder-host/send-to-user-tool.js";
import type { InboxBodyPicture } from "../inbox/inbox-store.js";

/** The most messages one writing call changes. */
const ROWS_PER_CALL = 5;

/** The query parameter that makes a call write, which a call without it never does. */
const WRITE_PARAMETER = "write";

/** A picture drawn in words, as SQL's own pattern finds one. */
const PICTURE_IN_WORDS = "!\\[[^\\]]*\\]\\(";

/** One message still in the old shape, with its Manager's account, workspace, and transcript. */
interface OldMessage {
  readonly agentId: string;
  readonly id: string;
  readonly text: string;
  readonly userId: string;
  readonly organizationId: string;
  readonly conversationId: string;
}

/** What one message's pictures read as: those that read, and every destination its words draw. */
interface ReadMessage {
  readonly message: OldMessage;
  readonly drawn: readonly string[];
  readonly files: readonly InboxBodyPicture[];
}

/** What a call did, in ids and counts alone. */
export interface ChatPictureBackfill {
  readonly dry: boolean;
  /** Messages still in the old shape: no files, and words that draw a picture. */
  readonly messages: number;
  readonly managers: number;
  readonly workspaces: number;
  /** Pictures their words draw. */
  readonly pictures: number;
  /** Of those, the pictures that read and would be carried. */
  readonly readable: number;
  /** Of those, the pictures that stay in the words as written. */
  readonly asWords: number;
  /** Messages with a picture to carry that this call neither changed nor failed, left for the next. */
  readonly left: number;
  /** Messages this call changed, by id, and the pictures it carried onto them. */
  readonly changed: readonly string[];
  readonly moved: number;
  /** Messages whose pictures read but could not be kept or written, by id. */
  readonly failed: readonly string[];
}

/** Every Manager message still in the old shape, the oldest first. */
function readOldMessages() {
  return Database.use((db) =>
    db
      .select({
        agentId: managerChatMessage.agentId,
        id: managerChatMessage.id,
        text: managerChatMessage.text,
        userId: agentTable.userId,
        organizationId: agentTable.organizationId,
        conversationId: agentTable.conversationId,
      })
      .from(managerChatMessage)
      .innerJoin(agentTable, eq(agentTable.id, managerChatMessage.agentId))
      .where(
        and(
          eq(agentTable.kind, AGENT_KIND.MANAGER),
          eq(managerChatMessage.authorKind, MANAGER_CHAT_AUTHOR.AGENT),
          sql`${managerChatMessage.attachments} = '[]'::jsonb`,
          sql`${managerChatMessage.text} ~ ${PICTURE_IN_WORDS}`,
        ),
      )
      .orderBy(asc(managerChatMessage.createdAt), asc(managerChatMessage.id)),
  );
}

/** The pictures a message's words draw that read, through the reader a message sent now reads them by; a sandbox path reads as none. */
function readMessage(message: OldMessage) {
  return Effect.gen(function* () {
    const poster = { userId: message.userId, organizationId: message.organizationId };

    const drawn = [
      ...new Set([...inboxSandboxPicturePaths(message.text), ...keptAddressesIn(message.text)]),
    ];

    const files: InboxBodyPicture[] = [];

    for (const destination of drawn) {
      const read = yield* readKeptPicture(poster, destination);

      if (read !== undefined && Result.isSuccess(read)) files.push(read.success);
    }

    return { message, drawn, files } satisfies ReadMessage;
  });
}

/**
 * One message's readable pictures kept beside its Manager's transcript and
 * written onto it with its words, in one statement, only where it still
 * carries no files; answers how many it carried, none where nothing was
 * written.
 */
function carry({ message, files }: ReadMessage) {
  return Effect.gen(function* () {
    const target = { userId: message.userId, conversationId: message.conversationId };
    const pictures = yield* chatAttachmentsOf(target, message.text, files);

    if (pictures.length === 0) return 0;
    const kept = new Set(pictures.map((each) => each.path));

    // Note that the words lose exactly the pictures now carried, and keep every other byte as it stood.
    const words = withoutPictures(message.text, (destination) => kept.has(destination));

    const written = yield* Database.use((db) =>
      db
        .update(managerChatMessage)
        .set({ text: words, attachments: pictures.map((each) => each.attachment) })
        .where(
          and(
            eq(managerChatMessage.agentId, message.agentId),
            eq(managerChatMessage.id, message.id),
            sql`${managerChatMessage.attachments} = '[]'::jsonb`,
          ),
        )
        .returning({ id: managerChatMessage.id }),
    );

    return written.length === 0 ? 0 : pictures.length;
  });
}

/** One call of the backfill: every old message counted, and, unless dry, a batch of those with a picture to carry changed. */
export function backfillChatPictures(dry: boolean) {
  return Effect.gen(function* () {
    const read = yield* Effect.forEach(yield* readOldMessages(), readMessage);
    const carrying = read.filter((each) => each.files.length > 0);
    const changed: string[] = [];
    const failed: string[] = [];
    let moved = 0;

    // Note that a message that fails, such as one over its Manager's room for pictures, is passed for the next, so it never holds back those after it; a call still changes at most a batch.
    for (const each of dry ? [] : carrying) {
      if (changed.length === ROWS_PER_CALL) break;
      const carried = yield* carry(each).pipe(Effect.orElseSucceed(() => -1));

      if (carried > 0) {
        changed.push(each.message.id);
        moved += carried;
      } else {
        failed.push(each.message.id);
      }
    }

    const pictures = read.reduce((sum, each) => sum + each.drawn.length, 0);
    const readable = read.reduce((sum, each) => sum + each.files.length, 0);

    const answer: ChatPictureBackfill = {
      dry,
      messages: read.length,
      managers: new Set(read.map((each) => each.message.agentId)).size,
      workspaces: new Set(read.map((each) => each.message.organizationId)).size,
      pictures,
      readable,
      asWords: pictures - readable,
      left: carrying.length - changed.length - failed.length,
      changed,
      moved,
      failed,
    };

    yield* Effect.logInfo(`chat picture backfill: ${JSON.stringify(answer)}`);

    return answer;
  });
}

/** The backfill as its scheduled call runs it: writing only where its address says `?write=1`, and dry otherwise. */
export function backfillChatPicturesCall(request: Request) {
  return backfillChatPictures(new URL(request.url).searchParams.get(WRITE_PARAMETER) !== "1");
}
