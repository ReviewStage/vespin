// comment-screens.tsx -- one thread of a task's description comments, in the comment sheet over the task: its comments as a thread's messages, the words it stands on as its heading, Resolve or Reopen in its bar, and the reply field docked at its foot; and a new thread on one block of the description, its words as the heading and the comment field docked under them.

import { signedInAccountId } from "@repo/credentials/snapshot";
import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { descriptionBlocks } from "@repo/features/description-blocks";
import {
  COMMENT_ACT,
  COMMENT_ACT_WORDS,
  COMMENT_DELETE_QUESTION,
  commentActs,
} from "@repo/features/description-comment-model";
import { COMMENT_NOTE } from "@repo/features/description-comment-notes";
import {
  DESCRIPTION_COMMENT_SCOPE,
  type DescriptionCommentEntry,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { LINK_DESTINATION, linkOf, taskLinkStep } from "@repo/features/link-grammar";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { readFailedWords, readingWords } from "@repo/features/words";
import { taskKey } from "@repo/features/workspace-key";
import { selectAccount } from "@repo/host/app-state-reads";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import {
  AskNote,
  AttachedPictures,
  BAR_TITLE,
  BUTTON_LOOK,
  BUZZ,
  buzz,
  Composer,
  ConfirmAsk,
  DICTATION_PHASE,
  EditingLine,
  EmptyState,
  GLYPH,
  GlassDock,
  glyphSymbol,
  NO_GROUND,
  NOTICE_KIND,
  PATH_PART,
  type PillFieldHandle,
  ROW_ACTION_TONE,
  Screen,
  ThreadPage,
  useColors,
  useFailureNotices,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useMemberPictures } from "../member-pictures.js";
import { useNewestNote } from "../newest-note.js";
import { LINK_OPENS, useOpenLink } from "../open-link.js";
import { useSheetAtHalf } from "../sheet-stack.js";
import {
  type CommentReply,
  commentAgents,
  forgetStartDrafts,
  type StartSpan,
  threadMessages,
  threadOpen,
  useCommentActs,
  useCommentMedia,
  useCommentReply,
  useCommentSettle,
  useCommentStart,
  useTaskCommentsRead,
  useTaskCommentsRetry,
} from "../tasks/use-comments.js";
import { useStandingPageThread } from "../tasks/use-page-comments.js";
import { type TaskOverview, useTaskOverview } from "../tasks/use-tasks.js";
import { useDictation } from "../use-dictation.js";
import { PicturesProvider } from "../use-pictures.js";
import { TaskMissing } from "./task-missing.js";

/** The panel's words for a thread: what its field says before anything is typed, how a resolved one ended, and what stands for words since deleted. */
const WORDS = {
  REPLY: "Reply",
  ADD_COMMENT: "Add a comment",
  RESOLVED: "Resolved",
  GONE: "Original content deleted",
  NOT_FOUND: "Comment not found",
  RESOLVE: "Resolve",
  REOPEN: "Reopen",
  CLOSE: "Close",
  COPY_LINK: "Copy link",
  ON_PAGE: "The whole page",
} as const;

/** The comment sheet's routes: a thread, by its id and its task, and a new thread on words of the task's description. */
export const COMMENT_ROUTE = {
  THREAD: "/task-comment",
  NEW: "/task-comment/new",
} as const;

/** Opens a thread of a task's description, or of one of its pages where `pageId` names one, in the comment sheet over the screen in front. */
export function useOpenCommentThread(): (
  taskId: string,
  threadId: string,
  pageId?: string,
) => void {
  const router = useRouter();

  // Note that the opener stands while the router does, so a page holding it in a memo's dependencies reads nothing again on each render.
  return useCallback(
    (taskId: string, threadId: string, pageId?: string) =>
      router.push({
        pathname: COMMENT_ROUTE.THREAD,
        params: {
          id: threadId,
          task: taskId,
          ...(pageId === undefined ? undefined : { page: pageId }),
        },
      }),
    [router],
  );
}

/** A new thread's span: a block's, by its Markdown offsets and the words it quotes, or words selected, with the Markdown they were measured in. */
type NewCommentSpan =
  | { readonly from: number; readonly to: number; readonly quote: string }
  | {
      readonly from: number;
      readonly to: number;
      readonly quote: string;
      readonly text: string;
    };

/** Opens a new thread on a span of a task's description in the comment sheet over the screen in front: a block's, found again in the description, or words selected, kept with the Markdown they were measured in. */
export function useOpenNewComment(): (taskId: string, span: NewCommentSpan) => void {
  const router = useRouter();

  return useCallback(
    (taskId: string, span: NewCommentSpan) => {
      const { from, to, quote } = span;
      const params = { task: taskId, from: `${from}`, to: `${to}`, quote };

      if (!("text" in span)) {
        router.push({ pathname: COMMENT_ROUTE.NEW, params });

        return;
      }

      const held = randomUUID();
      const block = { from, to, quote, scope: DESCRIPTION_COMMENT_SCOPE.WORDS };
      selectedSpans.set(held, { text: span.text, block });
      router.push({ pathname: COMMENT_ROUTE.NEW, params: { ...params, held } });
    },
    [router],
  );
}

/**
 * The comment sheet's bar: the task's path as its title, small and muted as
 * a page of the task names it, and the sheet's close at its leading edge.
 * Note that at half height the sheet stands on its own glass, so its page
 * paints no ground there (`useSheetAtHalf`).
 */
export function CommentSheetBar({
  path,
  half,
}: {
  readonly path: readonly string[];
  readonly half: boolean;
}) {
  const colors = useColors();
  const router = useRouter();

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: path.join(PATH_PART),
          headerTintColor: colors.TEXT,
          headerTitleStyle: { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: half ? NO_GROUND : colors.GROUND },
        }}
      />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={WORDS.CLOSE}
          onPress={() => router.back()}
        >
          {WORDS.CLOSE}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}

/** What an edit's field does with an `@` word: nothing, since an edit offers no mention list, as the thread's reply offers none. */
function noAtWord(): void {}

/** Copies a thread's link, which names the thread whichever of its comments it was copied from, as the panel's comment copies its thread's (`LINK_DESTINATION.COMMENT`), with the system's tap as it lands. */
function copyThreadLink(link: string): void {
  setStringAsync(link)
    .then(() => buzz(BUZZ.SUCCESS))
    .catch((cause: unknown) => {
      console.error("The comment's link could not be copied.", cause);
      buzz(BUZZ.ERROR);
    });
}

/** A comment field's head: the pictures it carries, each taken off on a press, and what its last send or a picture's bound said; none while it holds neither. */
export function fieldHead(pictures: CommentReply["pictures"], note: string | undefined) {
  if (pictures.attached.length === 0 && note === undefined) return undefined;

  return (
    <>
      <AttachedPictures pictures={pictures.attached} onDetach={pictures.detach} />
      {note === undefined ? null : <AskNote words={note} />}
    </>
  );
}

/** What a thread's page says while the task's comments are first read. */
const READING_COMMENTS = readingWords("the comments");

/** What a thread's page says where the task's comments could not be read, beside Try again. */
const COMMENTS_UNREAD = readFailedWords("the comments");

/** What the description is called while it is first read. */
const READING_DESCRIPTION = readingWords("the description");

/** What the page says where the description could not be read, beside Try again. */
const DESCRIPTION_UNREAD = readFailedWords("the description");

const TRY_AGAIN = "Try again";

/** Where a refused start's field opens again: its task, its block's span and words, and the thread id it went under. */
type Reopening = {
  readonly taskId: string;
  readonly from: string;
  readonly to: string;
  readonly quote: string;
  readonly again: string;
};

/**
 * How each thread standing in front puts the field its start was refused
 * from back in its own place, by the thread's id. Note that a new thread
 * opens before the service has taken it, so a refusal reopens its field only
 * where the person still looks at it, and says so in the failure notice
 * anywhere else; and that the thread's own page does the reopening, since
 * only it knows where it now stands on its tab's stack.
 */
const standingThreads = new Map<string, (reopening: Reopening) => void>();

/** The threads a send opened whose page has not yet stood, so a refusal that comes first waits for it. */
const openingThreads = new Set<string>();

/** Refusals that came before their thread's page stood, by the thread's id, which the page reopens as it first stands. */
const earlyRefusals = new Map<string, Reopening>();

/** The block or words a start is measured on, with the description's text it was measured in, kept for the field that sends it. */
interface MeasuredBlock {
  readonly text: string;
  readonly block: StartSpan;
}

/**
 * Words selected in the description for a new thread, by the key the new
 * thread's route names, with the Markdown they were measured in, which is
 * too large for a route to carry. Note that the field's Markdown may hold
 * words not saved yet, so the span is never found again in the description
 * as read, as a block's is.
 */
const selectedSpans = new Map<string, MeasuredBlock>();

/**
 * The blocks refused starts were measured on, by the thread id each went
 * under, which the reopened field's route names. Note that the field takes
 * the block and text the send was measured in rather than finding the block
 * again in the description as it now stands, which an edit since may have
 * moved, and that the text is too large for a route to carry. The words,
 * their key and why are kept with the block's draft (`useCommentStart`).
 */
const refusedBlocks = new Map<string, MeasuredBlock>();

/**
 * Lets go of what the comment sheet holds of a description as the account
 * signs out: new threads' drafts, the words selected and the blocks refused
 * starts were measured on, each with the description's text, so the next
 * account on the phone never opens on another's words.
 */
export function useCommentDraftsSignOut(signedIn: boolean): void {
  const wasSignedIn = useRef(signedIn);

  useEffect(() => {
    if (wasSignedIn.current && !signedIn) {
      forgetStartDrafts();
      selectedSpans.clear();
      refusedBlocks.clear();
      earlyRefusals.clear();
    }

    wasSignedIn.current = signedIn;
  }, [signedIn]);
}

/** The block a new comment's route names, by its Markdown offsets and the words it quotes; none where the route names no offsets. */
function routedBlock(from: string, to: string, quote: string): StartSpan | undefined {
  const start = Number(from);
  const end = Number(to);

  if (from === "" || to === "" || !Number.isInteger(start) || !Number.isInteger(end)) {
    return undefined;
  }

  return { from: start, to: end, quote };
}

/**
 * What a new comment's page shows where it has no block to answer: that the
 * block has no words where the description is held and holds none there,
 * its failure with Try again where it was never read and its read failed,
 * and the spinner while it is first read with no block the route names.
 */
function BlockState({ overview }: { readonly overview: TaskOverview | undefined }) {
  if (overview?.document !== undefined) {
    return <EmptyState title={COMMENT_NOTE.NO_WORDS} symbol={GLYPH.COMMENT} />;
  }

  const retry = overview?.documentRetry;

  if (retry === undefined) {
    return <EmptyState title={READING_DESCRIPTION} symbol={GLYPH.COMMENT} loading />;
  }

  return (
    <EmptyState
      title={DESCRIPTION_UNREAD}
      symbol={GLYPH.COMMENT}
      readFailed
      action={{ label: TRY_AGAIN, onPress: retry, look: BUTTON_LOOK.BORDERED }}
    />
  );
}

/**
 * What a thread's page draws where it holds no thread: the task's own
 * missing state while the task is not held (`TaskMissing`); reading while
 * its comments are on their way, those the phone kept among them, since a
 * thread started since they were kept is not among them; their read's
 * failure with Try again where none were ever held; and Comment not found
 * only once the service answered them with no such thread, so a thread
 * opened from a link never says it is gone before its read lands.
 */
function ThreadMissing({
  taskId,
  pageId,
  overview,
  comments,
}: {
  readonly taskId: string;
  readonly pageId: string | undefined;
  readonly overview: TaskOverview | undefined;
  readonly comments: HeldRead<readonly DescriptionCommentThread[]>;
}) {
  const retry = useTaskCommentsRetry(taskId, pageId);

  if (overview === undefined) return <TaskMissing taskId={taskId} notFound={WORDS.NOT_FOUND} />;

  if (comments.standing === HELD_STANDING.NEVER_FAILED) {
    return (
      <EmptyState
        title={COMMENTS_UNREAD}
        symbol={GLYPH.COMMENT}
        readFailed
        action={{ label: TRY_AGAIN, onPress: retry, look: BUTTON_LOOK.BORDERED }}
      />
    );
  }

  if (comments.standing !== HELD_STANDING.LIVE) {
    return <EmptyState title={READING_COMMENTS} symbol={GLYPH.COMMENT} loading />;
  }

  return <EmptyState title={WORDS.NOT_FOUND} symbol={GLYPH.NOT_FOUND} />;
}

/** A comment screen's path, as the bar names it: the task's name and its key. */
export function commentPath(overview: TaskOverview | undefined): readonly string[] {
  const task = overview?.task;

  const key =
    task?.number === undefined || overview?.workspace === undefined
      ? undefined
      : taskKey(overview.workspace.name, task.number);

  return [task?.name, key].filter((step): step is string => step !== undefined);
}

/** The words a thread stands on, as its heading quotes them, or that they are gone where it kept none of them. */
export function quoteOf(quote: string): string {
  return quote.trim() === "" ? WORDS.GONE : `“${quote.trim()}”`;
}

/** That the words a thread stands on were deleted since, said over the quote it keeps of them, as the panel's thread says it; none while they stand, or where it kept no quote, which its heading says alone. */
function goneOf(quote: string, anchored: boolean): string | undefined {
  return anchored || quote.trim() === "" ? undefined : WORDS.GONE;
}

/** What a thread's heading says: the words it stands on, a thread on a page's element its element's words, and one on a page whole the page's title, or that it is on the page before the service names it. */
function threadHeading(thread: DescriptionCommentThread): string {
  if (thread.scope === DESCRIPTION_COMMENT_SCOPE.PAGE) return thread.quote.trim() || WORDS.ON_PAGE;

  return quoteOf(thread.quote);
}

/**
 * One thread of a task's description, named by the route's `id` on the
 * task its `task` names: the words it stands on as its heading, Resolved
 * under them once it is, its comments, each by its writer, and, while it
 * stands open, the reply field docked over its foot, what a reply that did
 * not land said standing in the field's head. A resolved thread offers no
 * reply, as the panel's resolved thread offers none, until Reopen stands it
 * open again. A long press on a comment offers what the panel's comment
 * menu does: Copy link, which names the thread, and on the reader's own
 * comment Edit, which lays its words in the field to save in their place,
 * resolved or not, then Delete, or Delete thread on its first, which ask
 * first. The task's path stands small in
 * the bar, as a page of the task's does, and the bar's trailing button
 * resolves the thread, or reopens it once resolved, as the panel's check
 * on its first comment does. Opened from a split view's detail, it is
 * pushed on the tab's own stack over the whole window, as a compact window
 * pushes it.
 */
export function CommentThreadScreen() {
  const {
    id = "",
    task: taskId = "",
    page,
  } = useLocalSearchParams<{ id: string; task: string; page?: string }>();

  return <CommentThread threadId={id} taskId={taskId} pageId={page} />;
}

/** One thread of a task's description, or of the page `pageId` names, as `CommentThreadScreen` describes it. */
function CommentThread({
  threadId: id,
  taskId,
  pageId,
}: {
  readonly threadId: string;
  readonly taskId: string;
  readonly pageId: string | undefined;
}) {
  const half = useSheetAtHalf();
  const overview = useTaskOverview(taskId);
  // Note that a link opens on the tabs under the sheet, closing it, since a push from inside the sheet would stand the tabs again inside it.
  const openLink = useOpenLink(overview?.task.workspaceId, LINK_OPENS.OUT_OF_SHEET);
  const comments = useTaskCommentsRead(overview?.task.id, pageId);
  const thread = heldValue(comments)?.find((each) => each.id === id);
  const reply = useCommentReply(taskId, id);
  const media = useCommentMedia(overview?.task.id, thread);
  const settle = useCommentSettle(taskId);
  const pictureOf = useMemberPictures();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const readerId = account === undefined ? undefined : signedInAccountId(account);
  const router = useRouter();

  // Note that a deleted thread's sheet goes as the delete does, rather than standing Comment not found.
  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
  }, [router]);

  const commentActsOf = useCommentActs(taskId, id, leave);
  const editField = useRef<PillFieldHandle | null>(null);
  const { editing } = commentActsOf;
  // Note that a thread stands only while it is in front, since a page opened over the sheet keeps it mounted.
  const standing = useIsFocused();

  useEffect(() => {
    if (!standing) return;

    const reopen = (reopening: Reopening) => {
      const { taskId: task, ...span } = reopening;
      router.replace({ pathname: COMMENT_ROUTE.NEW, params: { task, ...span } });
    };

    standingThreads.set(id, reopen);
    openingThreads.delete(id);
    const early = earlyRefusals.get(id);

    if (early !== undefined) {
      earlyRefusals.delete(id);
      reopen(early);
    }

    return () => {
      standingThreads.delete(id);
    };
  }, [standing, id, router]);

  // Note that a page's thread stands for its own field too, which a refused start opens again in its place.
  useStandingPageThread(pageId === undefined ? undefined : id, standing);

  const agents = commentAgents([...(overview?.agents ?? []), ...(overview?.archived ?? [])]);

  const task = overview?.task;
  const path = commentPath(overview);

  const replyDictated = useDictation(reply.words, reply.onWords);
  // Note that one pick holds the newest refusal, a send's or a dictation's, so an older one never hides why the last act did not go.
  const replyNote = useNewestNote([reply.note, replyDictated.note]);

  // Note that while one of the reader's comments is edited the field holds its words, Send standing as Save, its files kept as they are, so it offers no +; Cancel gives the field back to the reply, whose words wait meanwhile.
  const composer =
    editing === undefined
      ? {
          placeholder: WORDS.REPLY,
          words: reply.words,
          onWords: reply.onWords,
          sendable: reply.sendable,
          onSend: reply.send,
          head: fieldHead(reply.pictures, replyNote),
          dictation: replyDictated.dictation,
          onAdd: reply.pictures.attach,
          onDropPictures: reply.pictures.drop,
        }
      : {
          placeholder: WORDS.REPLY,
          words: editing.words,
          onWords: commentActsOf.onEditWords,
          sendable: editing.words.trim() !== "",
          saving: { onSave: commentActsOf.saveEdit },
          focusAsk: commentActsOf.editAsk,
          // Note that the comment's own files are named to the field, so each marker that names one stands as its pill and is saved as written rather than escaped as words.
          pills: { field: editField, onAtWord: noAtWord, files: editing.files },
          head: (
            <>
              <EditingLine onCancel={commentActsOf.cancelEdit} />
              {editing.note === undefined ? null : <AskNote words={editing.note} />}
            </>
          ),
        };

  const link =
    task === undefined || overview?.workspace === undefined
      ? undefined
      : linkOf(
          { kind: LINK_DESTINATION.COMMENT, taskId: taskLinkStep(task), threadId: id },
          overview.workspace.slug ?? overview.workspace.id,
        );

  // A comment's long press after Copy message, in the panel's order: Copy link, then Edit, then a delete, red, each group set apart.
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
              // Note that a reply being dictated is sent to be heard first, as the strip's ✓ sends it, since the edit's field offers no strip to stop it and its words land in the reply that waits.
              if (replyDictated.dictation.phase === DICTATION_PHASE.RECORDING) {
                replyDictated.dictation.onFinish();
              }

              commentActsOf.startEdit(entry);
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
              onPress: () => commentActsOf.askDelete({ act, entryId: entry.id }),
            },
          ],
    );

    return [copies, edits, deletes].filter((group) => group.length > 0);
  };

  const drawn =
    thread === undefined ? undefined : threadMessages(thread, agents, pictureOf, media, menuOf);

  const question =
    commentActsOf.deleting === undefined
      ? undefined
      : COMMENT_DELETE_QUESTION[commentActsOf.deleting.act];

  // Note that each picture of the thread reads its own source where it is drawn, under the task it belongs to, so one landing draws that picture alone.
  const page =
    thread === undefined || task === undefined || drawn === undefined ? undefined : (
      <PicturesProvider
        owner={PICTURE_OWNER.TASK}
        ownerId={task.id}
        kind={PRODUCT_PICTURE_KIND.COMMENT}
      >
        <ThreadPage
          quoted
          path={path}
          status={task.status}
          title={threadHeading(thread)}
          gone={goneOf(thread.quote, thread.anchor !== undefined || thread.page !== undefined)}
          opening={drawn.opening}
          messages={drawn.messages}
          repository={task.repository}
          onOpenLink={openLink}
          standing={threadOpen(thread) ? undefined : WORDS.RESOLVED}
        />
      </PicturesProvider>
    );

  return (
    <>
      <CommentSheetBar path={path} half={half} />
      {thread === undefined ? null : (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon={glyphSymbol(threadOpen(thread) ? GLYPH.CHECK : GLYPH.RESTORE)}
            accessibilityLabel={threadOpen(thread) ? WORDS.RESOLVE : WORDS.REOPEN}
            // Note that Resolve and Reopen wait while the thread is only what the phone kept, since whether it stands open is the service's to say; a reply never waits.
            disabled={comments.standing === HELD_STANDING.KEPT}
            onPress={() => settle(thread)}
          >
            {threadOpen(thread) ? WORDS.RESOLVE : WORDS.REOPEN}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      )}
      {thread === undefined ? (
        <Screen clear={half}>
          <ThreadMissing taskId={taskId} pageId={pageId} overview={overview} comments={comments} />
        </Screen>
      ) : threadOpen(thread) || editing !== undefined ? (
        <GlassDock bar={<Composer {...composer} />}>
          <Screen clear={half}>{page}</Screen>
        </GlassDock>
      ) : (
        <Screen>{page}</Screen>
      )}
      <ConfirmAsk
        title={question?.title}
        message={question?.message}
        act={question?.act ?? ""}
        destructive
        presented={question !== undefined}
        onAct={commentActsOf.confirmDelete}
        onDismiss={commentActsOf.dismissDelete}
      />
    </>
  );
}

/**
 * A new thread on one block of a task's description, named by the route's
 * `from`, `to`, and `quote` (the block's words) on the task its `task`
 * names, as a long press on the block opens it: the block's words quoted as
 * its heading, as the thread they start will quote them, and the comment
 * field docked over its foot, whose send starts the thread and opens it in
 * this screen's place at once, as a document's comment opens its thread.
 * A send the service refused opens the field again on its words, with why
 * in its head, where the thread still stands, and says why in the failure
 * notice anywhere else. The heading and the field stand from the first
 * frame on the words the route names, before the description is read. The
 * block is kept as it stood when the screen first found it, so an edit
 * elsewhere in the description never takes the field away; where the
 * description held names no such block, it says so.
 */
export function NewCommentScreen() {
  const {
    task: taskId = "",
    from = "",
    to = "",
    quote = "",
    again,
    held,
  } = useLocalSearchParams<{
    task: string;
    from: string;
    to: string;
    quote: string;
    again?: string;
    held?: string;
  }>();

  return <NewComment taskId={taskId} from={from} to={to} quote={quote} again={again} held={held} />;
}

/** A new thread on one block of a task's description, as `NewCommentScreen` describes it. */
function NewComment({
  taskId,
  from,
  to,
  quote,
  again,
  held: selected,
}: {
  readonly taskId: string;
  readonly from: string;
  readonly to: string;
  readonly quote: string;
  /** The thread id a refused start went under, whose field this opens again on the block it was measured on. */
  readonly again?: string | undefined;
  /** The key words selected in the description were kept under (`selectedSpans`). */
  readonly held?: string | undefined;
}) {
  const router = useRouter();
  const half = useSheetAtHalf();
  const overview = useTaskOverview(taskId);
  // Note that a link opens on the tabs under the sheet, closing it, since a push from inside the sheet would stand the tabs again inside it.
  const openLink = useOpenLink(overview?.task.workspaceId, LINK_OPENS.OUT_OF_SHEET);
  const body = overview?.document?.description.body ?? "";

  // Note that the block must still quote the words it was opened on, so an edit that put other words at the same offsets before this read finds nothing rather than the wrong block.
  const found = useMemo(
    () =>
      descriptionBlocks(body).find(
        (each) => `${each.from}` === from && `${each.to}` === to && each.quote === quote,
      ),
    [body, from, to, quote],
  );

  // Note that the block is kept as it stood when first found, with the text it was measured in, because an edit elsewhere moves its offsets while it is being commented on, and the service carries a span measured in that text over to the text as it stands.
  const [held, setHeld] = useState<MeasuredBlock | undefined>(() =>
    again !== undefined
      ? refusedBlocks.get(again)
      : selected === undefined
        ? undefined
        : selectedSpans.get(selected),
  );

  const routed = useMemo(() => routedBlock(from, to, quote), [from, to, quote]);

  if (held === undefined && found !== undefined) setHeld({ text: body, block: found });

  // Note that the page and its field stand on the block the route names from the first frame, and the description held, kept or read, only measures it to send, so a description that no longer holds it says so.
  const block =
    held?.block ??
    (overview?.document === undefined && overview?.documentRetry === undefined
      ? routed
      : undefined);

  // Note that the words selected are let go of as this screen goes, sent, closed, or replaced by their thread, since it took them into its own state as it stood; a refused send reopens on `refusedBlocks` instead.
  useEffect(
    () => () => {
      if (selected !== undefined) selectedSpans.delete(selected);
    },
    [selected],
  );
  const notices = useFailureNotices();
  const start = useCommentStart(overview?.task.id ?? taskId, held?.text ?? body, block);
  const path = commentPath(overview);
  const task = overview?.task.id ?? taskId;

  // Note that the start is a declared write, drawn under its own id at once, so its thread opens in this screen's place as it goes; a refusal reopens this field on the words, under the same key, where the thread still stands in front.
  const send = (typed: string): boolean => {
    if (held === undefined) return false;
    const measured = held;

    const threadId = start.send(typed, (refused, noticed) => {
      const reopening = { taskId: task, from, to, quote, again: refused.threadId };
      const reopen = standingThreads.get(refused.threadId);

      if (reopen !== undefined || openingThreads.has(refused.threadId)) {
        refusedBlocks.set(refused.threadId, measured);
      }

      if (reopen !== undefined) {
        reopen(reopening);

        return;
      }

      if (openingThreads.delete(refused.threadId)) {
        earlyRefusals.set(refused.threadId, reopening);

        return;
      }

      // Note that a refusal the offline notice already said is not said again.
      if (!noticed) notices.say({ kind: NOTICE_KIND.REFUSED, words: refused.note });
    });

    if (threadId === undefined) return false;
    // Note that the same words sent again go under the same thread's id, so a refusal parked for an earlier send of them is let go rather than reopening this one.
    earlyRefusals.delete(threadId);
    openingThreads.add(threadId);
    router.replace({ pathname: COMMENT_ROUTE.THREAD, params: { id: threadId, task } });

    return true;
  };

  const startDictated = useDictation(start.words, start.onWords);
  const startNote = useNewestNote([start.note, startDictated.note]);

  const composer = {
    placeholder: WORDS.ADD_COMMENT,
    autoFocus: true,
    words: start.words,
    onWords: start.onWords,
    // Note that Send stands dimmed only while the description is first read, which measures the block it sends.
    sendable: start.sendable && held !== undefined,
    onSend: send,
    head: fieldHead(start.pictures, startNote),
    dictation: startDictated.dictation,
    onAdd: start.pictures.attach,
    onDropPictures: start.pictures.drop,
  };

  const empty = <BlockState overview={overview} />;

  const page =
    block === undefined ? undefined : (
      <ThreadPage
        quoted
        path={path}
        status={overview?.task.status}
        title={quoteOf(block.quote ?? "")}
        messages={[]}
        repository={overview?.task.repository}
        onOpenLink={openLink}
      />
    );

  return (
    <>
      <CommentSheetBar path={path} half={half} />
      {block === undefined ? (
        <Screen clear={half}>{empty}</Screen>
      ) : (
        <GlassDock bar={<Composer {...composer} />}>
          <Screen clear={half}>{page}</Screen>
        </GlassDock>
      )}
    </>
  );
}
