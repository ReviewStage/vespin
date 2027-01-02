import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  COMMENT_ACT,
  COMMENT_ACT_WORDS,
  COMMENT_DELETE_QUESTION,
  commentActs,
} from "@repo/features/description-comment-model";
import type {
  DescriptionCommentEntry,
  DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { selectAccount } from "@repo/host/app-state-reads";
import {
  AskNote,
  AttachedPictures,
  Composer,
  ConfirmAsk,
  DICTATION_PHASE,
  EditingLine,
  GLYPH,
  type PillFieldHandle,
  ROW_ACTION_TONE,
} from "@repo/ui-native";
import { type ReactNode, useMemo, useRef } from "react";
import { attachMenu } from "../attach-menu.js";
import { copyWords } from "../copy-words.js";
import { useAppState } from "../host/use-app-state.js";
import { useMemberPictures } from "../member-pictures.js";
import { useNewestNote } from "../newest-note.js";
import {
  type CommentAgent,
  type CommentMedia,
  type CommentReply,
  type ThreadDrawn,
  threadMessages,
  threadOpen,
  useCommentActs,
  useCommentReactions,
  useCommentReply,
} from "../tasks/use-comments.js";
import { useDictation } from "../use-dictation.js";

const WORDS = { REPLY: "Reply", COPY_LINK: "Copy link" } as const;

const NO_THREADS: readonly DescriptionCommentThread[] = [];

function noAtWord(): void {}

function copyThreadLink(link: string): void {
  copyWords(link, "The comment's link could not be copied.");
}

function fieldHead(pictures: CommentReply["pictures"], note: string | undefined) {
  const shown = [...pictures.attached, ...pictures.pending];

  if (shown.length === 0 && note === undefined) return undefined;

  return (
    <>
      <AttachedPictures pictures={shown} onDetach={pictures.detach} />
      {note === undefined ? null : <AskNote words={note} />}
    </>
  );
}

export function useCommentField(
  field: Pick<CommentReply, "words" | "onWords" | "pictures" | "sendable" | "note">,
  onSend: (typed: string) => boolean,
) {
  const dictated = useDictation(field.words, field.onWords);
  const note = useNewestNote([field.note, dictated.note]);

  return {
    words: field.words,
    onWords: field.onWords,
    sendable: field.sendable,
    onSend,
    head: fieldHead(field.pictures, note),
    dictation: dictated.dictation,
    addMenu: attachMenu(field.pictures.attach),
    onDropPictures: field.pictures.drop,
  };
}

export function useReaderId(): string | undefined {
  const account = useAppState(selectAccount);

  return account === undefined ? undefined : signedInAccountId(account);
}

interface CommentThreadPane {
  readonly drawn: ThreadDrawn | undefined;
  readonly bar: ReactNode;
  readonly asks: ReactNode;
}

export function useCommentThreadPane({
  taskId,
  threadId,
  thread,
  agents,
  media,
  link,
  onThreadGone,
}: {
  readonly taskId: string | undefined;
  readonly threadId: string;
  readonly thread: DescriptionCommentThread | undefined;
  readonly agents: ReadonlyMap<string, CommentAgent>;
  readonly media: CommentMedia;
  readonly link: string | undefined;
  readonly onThreadGone: () => void;
}): CommentThreadPane {
  const reply = useCommentReply(taskId, threadId);
  const replyField = useCommentField(reply, reply.send);
  const pictureOf = useMemberPictures();
  const readerId = useReaderId();
  const threads = useMemo(() => (thread === undefined ? NO_THREADS : [thread]), [thread]);
  const reacting = useCommentReactions(taskId, threads, readerId);
  const acting = useCommentActs(taskId, threadId, onThreadGone);
  const editField = useRef<PillFieldHandle | null>(null);
  const { editing } = acting;

  const composer =
    editing === undefined
      ? { placeholder: WORDS.REPLY, ...replyField }
      : {
          placeholder: WORDS.REPLY,
          words: editing.words,
          onWords: acting.onEditWords,
          sendable: editing.words.trim() !== "",
          saving: { onSave: acting.saveEdit },
          focusAsk: acting.editAsk,
          pills: { field: editField, onAtWord: noAtWord, files: editing.files },
          head: (
            <>
              <EditingLine onCancel={acting.cancelEdit} />
              {editing.note === undefined ? null : <AskNote words={editing.note} />}
            </>
          ),
        };

  const menuOf = (entry: DescriptionCommentEntry) => {
    const acts = thread === undefined ? [] : commentActs(thread, entry, readerId);

    const copies =
      link === undefined
        ? []
        : [
            {
              label: WORDS.COPY_LINK,
              symbol: GLYPH.LINK,
              tone: ROW_ACTION_TONE.NEUTRAL,
              onPress: () => copyThreadLink(link),
            },
          ];

    const edits = acts.includes(COMMENT_ACT.EDIT)
      ? [
          {
            label: COMMENT_ACT_WORDS[COMMENT_ACT.EDIT],
            symbol: GLYPH.EDIT,
            tone: ROW_ACTION_TONE.NEUTRAL,
            onPress: () => {
              if (replyField.dictation?.phase === DICTATION_PHASE.RECORDING) {
                replyField.dictation.onFinish();
              }

              acting.startEdit(entry);
            },
          },
        ]
      : [];

    const deletes = acts.flatMap((act) =>
      act === COMMENT_ACT.EDIT
        ? []
        : [
            {
              label: COMMENT_ACT_WORDS[act],
              symbol: GLYPH.DELETE,
              tone: ROW_ACTION_TONE.DESTRUCTIVE,
              onPress: () => acting.askDelete({ act, entryId: entry.id }),
            },
          ],
    );

    return [copies, edits, deletes].filter((group) => group.length > 0);
  };

  const question =
    acting.deleting === undefined ? undefined : COMMENT_DELETE_QUESTION[acting.deleting.act];

  return {
    drawn:
      thread === undefined
        ? undefined
        : threadMessages(thread, agents, pictureOf, media, menuOf, reacting.offersOf),
    bar:
      thread !== undefined && (threadOpen(thread) || editing !== undefined) ? (
        <Composer {...composer} />
      ) : null,
    asks: (
      <>
        {reacting.sheet}
        <ConfirmAsk
          title={question?.title}
          message={question?.message}
          act={question?.act ?? ""}
          destructive
          presented={question !== undefined}
          onAct={acting.confirmDelete}
          onDismiss={acting.dismissDelete}
        />
      </>
    ),
  };
}
