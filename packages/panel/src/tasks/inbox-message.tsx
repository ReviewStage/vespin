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
import { knownPictureSize } from "../picture-block.js";
import { pictureQuery } from "../picture-query.js";
import { selectAccount, useAppStateSlice } from "../use-app-state.js";
import { AgentActorRef, type AgentSubject } from "./agent-ref.js";
import { AttachedFileChips, attachmentChips } from "./attached-file-chips.js";
import { markedPictureFiles, useWordFiles, WordFilesContext } from "./file-chips.js";
import type { InboxCodeDoors } from "./inbox-code-card.js";
import { inboxFileChips } from "./inbox-model.js";
import {
  InboxPicture,
  InboxPictureSizes,
  InboxPictures,
  InboxPictureTile,
} from "./inbox-pictures.js";
import { LoneLinkCards } from "./lone-link-card.js";
import { SentWords } from "./skill-chip.js";
import { TranscriptWords } from "./transcript-blocks.js";
import { usePlainLinkNames, WordsWorkspace } from "./use-link-standing.js";
import type { InboxImageReads } from "./use-task-inbox.js";

const NO_FILES: NonNullable<InboxMessage["files"]> = [];

const MESSAGE_PICTURES_LABEL = "Pictures attached";

export interface ItemAgent {
  readonly subject: AgentSubject;
  readonly models: readonly CatalogModel[] | undefined;
  readonly onOpen: () => void;
}

export function AgentName({ by }: { by: ItemAgent }): React.JSX.Element {
  return <AgentActorRef subject={by.subject} models={by.models} onOpen={by.onOpen} nameOnly />;
}

type UseMessageWriterResult = { readonly author: CommentAuthor; readonly nameRef: ReactNode };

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
    <InboxPictureSizes files={files}>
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
    </InboxPictureSizes>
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
