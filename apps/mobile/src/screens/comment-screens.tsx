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
  TRY_AGAIN_WORDS,
  useColors,
  useFailureNotices,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { type Href, Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import {
  type PageSpot,
  usePageCommentStart,
  useStandingPageThread,
} from "../tasks/use-page-comments.js";
import { type TaskOverview, useTaskOverview } from "../tasks/use-tasks.js";
import { useDictation } from "../use-dictation.js";
import { PicturesProvider } from "../use-pictures.js";
import { TaskMissing } from "./task-missing.js";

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

export const COMMENT_ROUTE = {
  THREAD: "/task-comment",
  NEW: "/task-comment/new",
} as const;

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

type NewCommentSpan =
  | { readonly from: number; readonly to: number; readonly quote: string }
  | {
      readonly from: number;
      readonly to: number;
      readonly quote: string;
      readonly text: string;
    };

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

function noAtWord(): void {}

function copyThreadLink(link: string): void {
  setStringAsync(link)
    .then(() => buzz(BUZZ.SUCCESS))
    .catch((cause: unknown) => {
      console.error("The comment's link could not be copied.", cause);
      buzz(BUZZ.ERROR);
    });
}

function fieldHead(pictures: CommentReply["pictures"], note: string | undefined) {
  if (pictures.attached.length === 0 && note === undefined) return undefined;

  return (
    <>
      <AttachedPictures pictures={pictures.attached} onDetach={pictures.detach} />
      {note === undefined ? null : <AskNote words={note} />}
    </>
  );
}

const READING_COMMENTS = readingWords("the comments");

const COMMENTS_UNREAD = readFailedWords("the comments");

const READING_DESCRIPTION = readingWords("the description");

const DESCRIPTION_UNREAD = readFailedWords("the description");

type Reopening = {
  readonly taskId: string;
  readonly from: string;
  readonly to: string;
  readonly quote: string;
  readonly again: string;
};

const standingThreads = new Map<string, (reopening: Reopening) => void>();

const openingThreads = new Set<string>();

const earlyRefusals = new Map<string, Reopening>();

interface MeasuredBlock {
  readonly text: string;
  readonly block: StartSpan;
}

const selectedSpans = new Map<string, MeasuredBlock>();

const refusedBlocks = new Map<string, MeasuredBlock>();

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

function routedBlock(from: string, to: string, quote: string): StartSpan | undefined {
  const start = Number(from);
  const end = Number(to);

  if (from === "" || to === "" || !Number.isInteger(start) || !Number.isInteger(end)) {
    return undefined;
  }

  return { from: start, to: end, quote };
}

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
      action={{ label: TRY_AGAIN_WORDS, onPress: retry, look: BUTTON_LOOK.BORDERED }}
    />
  );
}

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
        action={{ label: TRY_AGAIN_WORDS, onPress: retry, look: BUTTON_LOOK.BORDERED }}
      />
    );
  }

  if (comments.standing !== HELD_STANDING.LIVE) {
    return <EmptyState title={READING_COMMENTS} symbol={GLYPH.COMMENT} loading />;
  }

  return <EmptyState title={WORDS.NOT_FOUND} symbol={GLYPH.NOT_FOUND} />;
}

export function commentPath(overview: TaskOverview | undefined): readonly string[] {
  const task = overview?.task;

  const key =
    task?.number === undefined || overview?.workspace === undefined
      ? undefined
      : taskKey(overview.workspace.name, task.number);

  return [task?.name, key].filter((step): step is string => step !== undefined);
}

function quoteOf(quote: string): string {
  return quote.trim() === "" ? WORDS.GONE : `“${quote.trim()}”`;
}

function goneOf(quote: string, anchored: boolean): string | undefined {
  return anchored || quote.trim() === "" ? undefined : WORDS.GONE;
}

function threadHeading(thread: DescriptionCommentThread): string {
  if (thread.scope === DESCRIPTION_COMMENT_SCOPE.PAGE) return thread.quote.trim() || WORDS.ON_PAGE;

  return quoteOf(thread.quote);
}

export function CommentThreadScreen() {
  const {
    id = "",
    task: taskId = "",
    page,
  } = useLocalSearchParams<{ id: string; task: string; page?: string }>();

  return <CommentThread threadId={id} taskId={taskId} pageId={page} />;
}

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

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
  }, [router]);

  const commentActsOf = useCommentActs(taskId, id, leave);
  const editField = useRef<PillFieldHandle | null>(null);
  const { editing } = commentActsOf;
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

  useStandingPageThread(pageId === undefined ? undefined : id, standing);

  const agents = commentAgents([...(overview?.agents ?? []), ...(overview?.archived ?? [])]);

  const task = overview?.task;
  const path = commentPath(overview);

  const replyDictated = useDictation(reply.words, reply.onWords);
  const replyNote = useNewestNote([reply.note, replyDictated.note]);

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
 * What a new comment is anchored to, as its route's parameters name it:
 * words of the task's description, by their span and quote, or a page an
 * agent showed, by its id and version, and the element picked in it where
 * the comment is on part of the page rather than the whole.
 */
type NewCommentParams = {
  task: string;
  from?: string;
  to?: string;
  quote?: string;
  again?: string;
  held?: string;
  page?: string;
  version?: string;
  title?: string;
  path?: string;
  section?: string;
};

/** A new comment's field and what its send does, as either anchor's start hands them. */
type NewCommentStart = {
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly pictures: CommentReply["pictures"];
  readonly note: string | undefined;
  readonly sendable: boolean;
  readonly onSend: (typed: string) => boolean;
};

/**
 * The comment sheet a new thread is started in, whatever it is anchored to:
 * the sheet's bar, then what is quoted under the field's glass, or `empty`
 * in its place while there is nothing to quote yet.
 */
function NewCommentSheet({
  overview,
  heading,
  empty,
  start,
}: {
  readonly overview: TaskOverview | undefined;
  /** What the new thread quotes; none while its anchor is not read. */
  readonly heading: string | undefined;
  readonly empty?: ReactNode;
  readonly start: NewCommentStart;
}) {
  const half = useSheetAtHalf();
  const openLink = useOpenLink(overview?.task.workspaceId, LINK_OPENS.OUT_OF_SHEET);
  const path = commentPath(overview);
  const dictated = useDictation(start.words, start.onWords);
  const note = useNewestNote([start.note, dictated.note]);

  const composer = {
    placeholder: WORDS.ADD_COMMENT,
    autoFocus: true,
    words: start.words,
    onWords: start.onWords,
    sendable: start.sendable,
    onSend: start.onSend,
    head: fieldHead(start.pictures, note),
    dictation: dictated.dictation,
    onAdd: start.pictures.attach,
    onDropPictures: start.pictures.drop,
  };

  return (
    <>
      <CommentSheetBar path={path} half={half} />
      {heading === undefined ? (
        <Screen clear={half}>{empty}</Screen>
      ) : (
        <GlassDock bar={<Composer {...composer} />}>
          <Screen clear={half}>
            <ThreadPage
              quoted
              path={path}
              status={overview?.task.status}
              title={heading}
              messages={[]}
              repository={overview?.task.repository}
              onOpenLink={openLink}
            />
          </Screen>
        </GlassDock>
      )}
    </>
  );
}

/** A new thread on a page an agent showed, on the element picked in it or the page whole. */
function NewPageComment({
  params,
  page,
}: {
  readonly params: NewCommentParams;
  readonly page: string;
}) {
  const { task: taskId, version = "", title = "", path, quote = "", section = "" } = params;
  const router = useRouter();
  const overview = useTaskOverview(taskId);
  const task = overview?.task.id ?? taskId;

  const spot = useMemo<PageSpot>(
    () => ({
      pageId: page,
      version: Number(version),
      element: path === undefined ? undefined : { path, quote, section },
    }),
    [page, version, path, quote, section],
  );

  const field = useMemo<Href>(
    () => ({
      pathname: COMMENT_ROUTE.NEW,
      params: {
        task: taskId,
        page,
        version,
        title,
        ...(path === undefined ? undefined : { path, quote, section }),
      },
    }),
    [taskId, page, version, title, path, quote, section],
  );

  const start = usePageCommentStart(task, spot, field);

  const send = (typed: string): boolean => {
    const threadId = start.send(typed);

    if (threadId === undefined) return false;
    router.replace({ pathname: COMMENT_ROUTE.THREAD, params: { id: threadId, task, page } });

    return true;
  };

  const heading =
    spot.element === undefined ? title.trim() || WORDS.ON_PAGE : quoteOf(spot.element.quote);

  return (
    <NewCommentSheet overview={overview} heading={heading} start={{ ...start, onSend: send }} />
  );
}

/** A new thread on words of the task's description, by their span and quote. */
function NewDescriptionComment({ params }: { readonly params: NewCommentParams }) {
  const { task: taskId, from = "", to = "", quote = "", again, held: selected } = params;
  const router = useRouter();
  const overview = useTaskOverview(taskId);
  const body = overview?.document?.description.body ?? "";

  const found = useMemo(
    () =>
      descriptionBlocks(body).find(
        (each) => `${each.from}` === from && `${each.to}` === to && each.quote === quote,
      ),
    [body, from, to, quote],
  );

  const [held, setHeld] = useState<MeasuredBlock | undefined>(() =>
    again !== undefined
      ? refusedBlocks.get(again)
      : selected === undefined
        ? undefined
        : selectedSpans.get(selected),
  );

  const routed = useMemo(() => routedBlock(from, to, quote), [from, to, quote]);

  if (held === undefined && found !== undefined) setHeld({ text: body, block: found });

  const block =
    held?.block ??
    (overview?.document === undefined && overview?.documentRetry === undefined
      ? routed
      : undefined);

  useEffect(
    () => () => {
      if (selected !== undefined) selectedSpans.delete(selected);
    },
    [selected],
  );
  const notices = useFailureNotices();
  const start = useCommentStart(overview?.task.id ?? taskId, held?.text ?? body, block);
  const task = overview?.task.id ?? taskId;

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

      if (!noticed) notices.say({ kind: NOTICE_KIND.REFUSED, words: refused.note });
    });

    if (threadId === undefined) return false;
    earlyRefusals.delete(threadId);
    openingThreads.add(threadId);
    router.replace({ pathname: COMMENT_ROUTE.THREAD, params: { id: threadId, task } });

    return true;
  };

  return (
    <NewCommentSheet
      overview={overview}
      heading={block === undefined ? undefined : quoteOf(block.quote ?? "")}
      empty={<BlockState overview={overview} />}
      start={{ ...start, sendable: start.sendable && held !== undefined, onSend: send }}
    />
  );
}

/**
 * A new comment thread in the comment sheet, on what its route anchors it
 * to: a page an agent showed where the route names one, else words of the
 * task's description.
 */
export function NewCommentScreen() {
  const params = useLocalSearchParams<NewCommentParams>();
  const anchored = { ...params, task: params.task ?? "" };

  if (params.page !== undefined) return <NewPageComment params={anchored} page={params.page} />;

  return <NewDescriptionComment params={anchored} />;
}
