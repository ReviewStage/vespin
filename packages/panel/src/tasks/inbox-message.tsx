import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { MessageAttachment } from "@repo/features/agent-wire";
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
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ErrorState, PictureSet } from "@repo/ui";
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
import { useMemo } from "react";
import { unreadShown } from "../failure-report.js";
import { useMemberDirectory } from "../member-directory.js";
import { knownPictureSize } from "../picture-block.js";
import { pictureQuery } from "../picture-query.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { AttachedFileChips, attachmentChips } from "./attached-file-chips.js";
import { markedPictureFiles, useWordFiles, WordFilesContext } from "./file-chips.js";
import { inboxFileChips } from "./inbox-model.js";
import { InboxPicture, InboxPictureFiles, InboxPictureTile } from "./inbox-pictures.js";
import { QuoteHolderOf } from "./message-preview-read.js";
import { SentWords } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";
import { usePlainLinkNames } from "./use-link-standing.js";
import type { InboxImageReads } from "./use-task-inbox.js";

const NO_FILES: NonNullable<InboxMessage["files"]> = [];

type InboxFile = NonNullable<InboxMessage["files"]>[number];

const MESSAGE_PICTURES_LABEL = "Pictures attached";

function CommentFiles({
  itemId,
  files,
  named,
  words,
  reads,
}: {
  itemId: string;
  files: NonNullable<InboxMessage["files"]>;
  named: NonNullable<InboxMessage["files"]>;
  words: string | undefined;
  reads: ReadonlyMap<string, InboxFileRead>;
}): React.ReactNode {
  const { pictures, others } = useMemo(
    () => inboxCommentFiles(files, words, itemId),
    [files, words, itemId],
  );

  const played = pictures.filter((file) => isPlayedType(file.mediaType));
  const stills = pictures.filter((file) => !isPlayedType(file.mediaType));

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
              size={knownPictureSize(file.width, file.height)}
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

type InboxFileRead = UseQueryResult<PictureRead>;

function readUrls(reads: ReadonlyMap<string, InboxFileRead>): ReadonlyMap<string, string> {
  return new Map(
    [...reads].flatMap(([id, read]) =>
      read.data?.kind === PICTURE_STATE.READY ? [[id, read.data.url] as const] : [],
    ),
  );
}

function useInboxFileUrls(
  itemId: string,
  files: readonly InboxFile[],
): ReadonlyMap<string, string> {
  const queries = useQueries({
    queries: files.map((file) => pictureQuery(itemId, file.attachmentId)),
  });

  return new Map(
    files.flatMap((file, at) => {
      const read = queries[at]?.data;

      return read?.kind === PICTURE_STATE.READY ? [[file.attachmentId, read.url] as const] : [];
    }),
  );
}

export function useInboxFileChips(itemId: string, files: readonly InboxFile[]): FileChip[] {
  return inboxFileChips(files, useInboxFileUrls(itemId, files));
}

export function useInboxLinePieces(
  item: InboxRow,
  nameOf: Parameters<typeof inboxPreviewPieces>[1],
  ticked: readonly number[],
): readonly (string | FileChip)[] {
  const links = usePlainLinkNames();
  const urls = useInboxFileUrls(item.id, inboxLineFiles(item));

  return inboxPreviewPieces(item, nameOf, ticked, links).map((piece) =>
    Predicate.isString(piece) ? piece : (inboxFileChips([piece], urls)[0] ?? piece.name),
  );
}

export function MessageWords({
  agentId,
  ...words
}: {
  agentId: string;
  itemId: string;
  message: InboxMessage;
  images: InboxImageReads;
}): React.JSX.Element {
  return (
    <QuoteHolderOf holder={{ agentId, messageId: words.message.id }}>
      <MessageWordsOf {...words} />
    </QuoteHolderOf>
  );
}

function MessageWordsOf({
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

  const marked = useMemo(() => {
    if (fromAgent) return { words: message.text, files: chips };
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
    <InboxPictureFiles value={files}>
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
    </InboxPictureFiles>
  );
}

interface MessageFiles {
  readonly files: NonNullable<InboxMessage["files"]>;
  readonly reads: ReadonlyMap<string, InboxFileRead>;
  readonly chips: readonly FileChip[];
}

export function useMessageFiles(
  itemId: string,
  message: InboxMessage,
  images: InboxImageReads,
): MessageFiles {
  const files = useMemo(() => {
    const carried = optionFileIds(message.ask);
    const all = message.files ?? NO_FILES;

    return carried.size === 0 ? all : all.filter((file) => !carried.has(file.attachmentId));
  }, [message.files, message.ask]);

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

const DRAFT_HEAD = {
  YOU: "You",
} as const;

export function useReader(readerId: string | undefined): Actor {
  const account = useAppStateSlice(selectAccount);
  const { members } = useMemberDirectory();
  const member = members?.find((each) => each.userId === readerId);

  if (member !== undefined) return memberActor(member, readerId);

  if (account?.status === ACCOUNT_STATUS.SIGNED_IN) return accountActor(account);

  if (readerId !== undefined) {
    return { kind: ACTOR_KIND.PERSON, userId: readerId, name: DRAFT_HEAD.YOU, you: true };
  }

  return { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.UNNAMED };
}

export function SendingReplyWords({
  text,
  attachments,
  uploading = true,
}: {
  text: string;
  attachments: readonly MessageAttachment[];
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
