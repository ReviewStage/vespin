import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { AgentAttachment } from "@repo/features/agent-wire";
import type { FileChip } from "@repo/features/attachment-model";
import { isPlayedType } from "@repo/features/conversation-picture-wire";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  inboxCommentFiles,
  inboxLineFiles,
  inboxPreviewPieces,
} from "@repo/features/inbox-list-model";
import { INBOX_MESSAGE_AUTHOR, type InboxMessage, optionFileIds } from "@repo/features/inbox-wire";
import { MEDIA_READ_WORDS } from "@repo/features/media-read-words";
import type { CatalogModel } from "@repo/features/models-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { type CommentAuthor, ErrorState, PictureSet } from "@repo/ui";
import {
  ACTOR_KIND,
  type Actor,
  accountActor,
  memberActor,
  SOMEONE_REASON,
} from "@repo/ui/actor-model";
import { PICTURE_STATE, type PictureRead } from "@repo/ui/picture-read";
import { type UseQueryResult, useQueries } from "@tanstack/react-query";
import { Predicate } from "effect";
import { type ReactNode, useMemo } from "react";
import { ActorRef, commentAuthor } from "../actor-ref.js";
import { unreadShown } from "../failure-report.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { pictureQuery } from "../picture-query.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { AgentActorRef, type AgentSubject } from "./agent-ref.js";
import { AttachedFileChips, attachmentChips } from "./attached-file-chips.js";
import { markedPictureFiles, useWordFiles, WordFilesContext } from "./file-chips.js";
import type { InboxCodeDoors } from "./inbox-code-card.js";
import { inboxFileChips } from "./inbox-model.js";
import { InboxPicture, InboxPictures, InboxPictureTile } from "./inbox-pictures.js";
import { LoneLinkCards } from "./lone-link-card.js";
import { SentWords } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";
import { usePlainLinkNames, WordsWorkspace } from "./use-link-standing.js";
import type { InboxImageReads } from "./use-task-inbox.js";

/**
 * inbox-message.tsx -- an Inbox item's message as every place draws it: its words, the files it carried, the agent named with its card, and the item's words read where they belong.
 *
 * A thread's pane (`inbox-pane.tsx`) draws a message through these. Words under `ItemWords` read their
 * links under the item's workspace, a pull request alone on its line as its
 * card with its title and lines (`lone-link-card.tsx`), and draw the item's
 * own pictures through the reads it is handed (`inbox-pictures.tsx`).
 */

/** No files, one array so a comment that has none hands down the same one. */
const NO_FILES: NonNullable<InboxMessage["files"]> = [];

/** What a message's pictures over its words are heard as, together. */
const MESSAGE_PICTURES_LABEL = "Pictures attached";

/** The item's agent as a thread names it, the catalog its card names the model from, and the press that opens its tab. */
export interface ItemAgent {
  readonly subject: AgentSubject;
  readonly models: readonly CatalogModel[] | undefined;
  readonly onOpen: () => void;
}

/** The agent named at a message's head, whose tile its comment's face draws: its name, which hangs its card and opens its tab. */
export function AgentName({ by }: { by: ItemAgent }): React.JSX.Element {
  return <AgentActorRef subject={by.subject} models={by.models} onOpen={by.onOpen} nameOnly />;
}

type UseMessageWriterResult = { readonly author: CommentAuthor; readonly nameRef: ReactNode };

/**
 * A message's writer as its comment's head draws them: a member by their
 * face and name, which hangs their card, and the agent by its tile and its
 * name, which hangs the agent's card and opens its tab.
 */
export function useMessageWriter(
  message: InboxMessage | undefined,
  by: ItemAgent,
): UseMessageWriterResult {
  const member = usePerson(message?.member);

  if (message?.author === INBOX_MESSAGE_AUTHOR.AGENT) {
    return { author: commentAuthor(by.subject.tile), nameRef: <AgentName by={by} /> };
  }

  return { author: commentAuthor(member), nameRef: <ActorRef actor={member} nameOnly /> };
}

/**
 * Where an item's words are drawn: under its own workspace, by its id, so a
 * link reads what it names through that workspace's connections; its own
 * pictures read through `images`, one viewer walking them; and a link alone
 * on its line drawn as its card, a file's lines read through `code`.
 */
export function ItemWords({
  itemId,
  workspaceId,
  images,
  code,
  children,
}: {
  itemId: string;
  workspaceId: string | undefined;
  images: InboxImageReads;
  code: InboxCodeDoors | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const cards = useMemo(() => (code === undefined ? undefined : { code }), [code]);

  const pictured = (
    <InboxPictures itemId={itemId} control={images}>
      {cards === undefined ? children : <LoneLinkCards doors={cards}>{children}</LoneLinkCards>}
    </InboxPictures>
  );

  return <WordsWorkspace value={workspaceId}>{pictured}</WordsWorkspace>;
}

/**
 * The files a message on the thread carried, drawn over its words. A picture its words
 * name already stands there, as an agent's do, so it is not drawn again;
 * a recording or a sound clip plays where it stands, its own block at the
 * transcript's player size (`InboxPicture`), and every other picture is
 * drawn as a thumbnail of one height (`PictureSet`'s `thumbnails`,
 * `InboxPictureTile`), a press or a player's Expand opening it full size,
 * the item's viewer walking it with the rest (`inbox-pictures.tsx`),
 * and any other file as the agent's tab draws a sent message's, its chip
 * (`attached-file-chips.tsx`). Each asks for its bytes as it is first
 * drawn, through the same read a picture in its words takes, and a chip
 * is drawn by its name alone until they land; where a file's read did not
 * answer, a line under the files says so with Retry, as a picture's does.
 */
function CommentFiles({
  itemId,
  files,
  named,
  words,
  reads,
}: {
  itemId: string;
  files: NonNullable<InboxMessage["files"]>;
  /** The files a member's words draw as their chips, whose chip offers no Retry, so a read of one that did not answer is said here. */
  named: NonNullable<InboxMessage["files"]>;
  /** The comment's words, whose own pictures stand where they name them; none where it wrote none. */
  words: string | undefined;
  /** Each file's read, by its id (`MessageWords`). */
  reads: ReadonlyMap<string, InboxFileRead>;
}): React.ReactNode {
  const { pictures, others } = useMemo(
    () => inboxCommentFiles(files, words, itemId),
    [files, words, itemId],
  );

  const played = pictures.filter((file) => isPlayedType(file.mediaType));
  const stills = pictures.filter((file) => !isPlayedType(file.mediaType));

  // Note that a picture's tile says itself where its read did not answer (`InboxPictureTile`), so only the other files' are said here, the words' chips among them.
  const failed = [...others, ...named].flatMap((file) => {
    const read = reads.get(file.attachmentId);

    return read?.isError === true && !read.isFetching ? [read] : [];
  });

  return (
    <>
      {played.map((file) => (
        <InboxPicture
          key={file.attachmentId}
          attachmentId={file.attachmentId}
          alt={file.name}
          caption={undefined}
          name={file.name}
        />
      ))}
      {stills.length === 0 ? null : (
        <PictureSet label={MESSAGE_PICTURES_LABEL} count={stills.length} thumbnails>
          {stills.map((file) => (
            <InboxPictureTile
              key={file.attachmentId}
              attachmentId={file.attachmentId}
              name={file.name}
            />
          ))}
        </PictureSet>
      )}
      {others.length === 0 ? null : (
        <AttachedFileChips files={inboxFileChips(others, readUrls(reads))} />
      )}
      {failed.length === 0 ? null : (
        <div data-inbox-files-failed="">
          <ErrorState
            failure={unreadShown(FAILURE_SURFACE.INBOX_FILES_READ)}
            onRetry={() => {
              for (const read of failed) void read.refetch();
            }}
          >
            {MEDIA_READ_WORDS.FILES_FAILED}
          </ErrorState>
        </div>
      )}
    </>
  );
}

/** One of a message's files as read: its bytes once they land, and why the read did not answer. */
type InboxFileRead = UseQueryResult<PictureRead>;

/** Each file's `data:` URL among the reads that landed, by its id. */
function readUrls(reads: ReadonlyMap<string, InboxFileRead>): ReadonlyMap<string, string> {
  return new Map(
    [...reads].flatMap(([id, read]) =>
      read.data?.kind === PICTURE_STATE.READY ? [[id, read.data.url] as const] : [],
    ),
  );
}

/**
 * An item's row's second line as its pieces (`inboxPreviewPieces`), each
 * file it places as the chip its words draw (`LineWords`): a picture's bytes
 * where the window already holds them, read by its thread, and its glyph
 * where not. Note that a row reads no picture of its own, because a long
 * Inbox would read every picture of every latest message just to list them.
 */
export function useInboxLinePieces(
  item: InboxRow,
  nameOf: Parameters<typeof inboxPreviewPieces>[1],
  ticked: readonly number[],
): readonly (string | FileChip)[] {
  const links = usePlainLinkNames();
  const files = inboxLineFiles(item);

  const queries = useQueries({
    queries: files.map((file) => pictureQuery(item.id, file.attachmentId)),
  });

  const urls = new Map(
    files.flatMap((file, at) => {
      const read = queries[at]?.data;

      return read?.kind === PICTURE_STATE.READY ? [[file.attachmentId, read.url] as const] : [];
    }),
  );

  return inboxPreviewPieces(item, nameOf, ticked, links).map((piece) =>
    Predicate.isString(piece) ? piece : (inboxFileChips([piece], urls)[0] ?? piece.name),
  );
}

/**
 * A message's files and words, as its thread draws them: the files it
 * carried over its words, the agent's words drawn as its question's are and
 * a member's as a sent message's, a Markdown document either way, each file
 * a member's words name drawn in them rather than over them.
 */
export function MessageWords({
  itemId,
  message,
  images,
}: {
  itemId: string;
  message: InboxMessage;
  images: InboxImageReads;
}): React.JSX.Element {
  const fromAgent = message.author === INBOX_MESSAGE_AUTHOR.AGENT;
  const { files, reads, chips } = useMessageFiles(itemId, message, images);

  // Note that an agent's words write no markers, so they name none of its files, and that each picture a member put in is marked in their words, so it draws as its chip there (`markedPictureFiles`).
  const marked = useMemo(() => {
    if (fromAgent) return { words: message.text, files: chips };
    // Note that a picture the words draw by its address stands there alone (`inboxCommentFiles`), so it takes no marker.
    const { pictures, others } = inboxCommentFiles(files, message.text, itemId);
    const listed = new Set([...pictures, ...others]);

    const inline = new Set(
      chips.filter((_, at) => {
        const file = files[at];

        return file !== undefined && !listed.has(file);
      }),
    );

    return markedPictureFiles(message.text, chips, inline);
  }, [fromAgent, message.text, chips, files, itemId]);

  const shown = useWordFiles(marked.files, fromAgent ? "" : marked.words);
  const { named, viewer } = shown;
  const besides = (at: number) => shown.beside.some((chip) => chip === marked.files[at]);

  return (
    <WordFilesContext value={named}>
      <CommentFiles
        itemId={itemId}
        files={files.filter((_, at) => besides(at))}
        named={files.filter((_, at) => !besides(at))}
        words={message.text}
        reads={reads}
      />
      {marked.words === "" ? null : (
        <div
          className="inbox-message-words m-0 leading-reading select-text"
          data-inbox-message-text=""
        >
          {fromAgent ? (
            <TranscriptWords text={message.text} asDocument />
          ) : (
            <SentWords text={marked.words} asDocument />
          )}
        </div>
      )}
      {viewer}
    </WordFilesContext>
  );
}

/** A message's files as its thread reads them (`useMessageFiles`). */
interface MessageFiles {
  readonly files: NonNullable<InboxMessage["files"]>;
  readonly reads: ReadonlyMap<string, InboxFileRead>;
  readonly chips: readonly FileChip[];
}

/**
 * A message's files as its thread reads them: those it carried, but the
 * ones its ask's options carry, each's read, and each as its chip, which
 * its words and a copy of it name. Note that each file is read once, as it
 * is first drawn, and kept as the window's pictures are, so a second reader
 * of the same message reads nothing again.
 */
export function useMessageFiles(
  itemId: string,
  message: InboxMessage,
  images: InboxImageReads,
): MessageFiles {
  // Note that the files its ask's options carry stand on their cards, so the message draws them nowhere else.
  const files = useMemo(() => {
    const carried = optionFileIds(message.ask);
    const all = message.files ?? NO_FILES;

    return carried.size === 0 ? all : all.filter((file) => !carried.has(file.attachmentId));
  }, [message.files, message.ask]);

  // Note that each file is read once, as it is first drawn, and kept as the window's pictures are.
  const queries = useQueries({
    queries: files.map((file) => pictureQuery(itemId, file.attachmentId, images.read)),
  });

  const reads = new Map(
    files.flatMap((file, at) => {
      const read = queries[at];

      return read === undefined ? [] : [[file.attachmentId, read] as const];
    }),
  );

  const chips = inboxFileChips(files, readUrls(reads));

  return { files, reads, chips };
}

/** What the reader's own head names them by, where nothing else names them. */
const DRAFT_HEAD = {
  YOU: "You",
} as const;

/** The reader as the window draws them: as the workspace's members list them, else as their account signs in, else by their id alone. */
export function useReader(readerId: string | undefined): Actor {
  const account = useAppStateSlice(selectAccount);
  const { members } = useMemberDirectory();
  const member = members?.find((each) => each.userId === readerId);

  if (member !== undefined) return memberActor(member, readerId);

  if (account?.status === ACCOUNT_STATUS.SIGNED_IN) return accountActor(account);

  // Note that a reader known by their id alone is still drawn as a person, by the words the head names them with.
  if (readerId !== undefined) {
    return { kind: ACTOR_KIND.PERSON, userId: readerId, name: DRAFT_HEAD.YOU, you: true };
  }

  return { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.UNNAMED };
}

/** A reply of the reader's not yet on the thread, on its way or not delivered: each file its words name drawn in them as its chip, and the rest over them under the upload's cover while it goes. */
export function SendingReplyWords({
  text,
  attachments,
  uploading = true,
}: {
  text: string;
  attachments: readonly AgentAttachment[];
  uploading?: boolean;
}): React.JSX.Element {
  const marked = markedPictureFiles(text, attachmentChips(attachments));
  const shown = useWordFiles(marked.files, marked.words, uploading);

  return (
    <WordFilesContext value={shown.named}>
      {shown.beside.length === 0 ? null : (
        <AttachedFileChips files={shown.beside} uploading={uploading} />
      )}
      {marked.words === "" ? null : (
        <div
          className="inbox-message-words m-0 leading-reading select-text"
          data-inbox-message-text=""
        >
          <SentWords text={marked.words} asDocument />
        </div>
      )}
      {shown.viewer}
    </WordFilesContext>
  );
}
