import type { DescriptionCommentThread } from "@repo/features/description-comment-wire";
import { readFailedWords, readingWords } from "@repo/features/words";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  BUTTON_LOOK,
  Composer,
  EmptyState,
  GLYPH,
  GlassDock,
  LIST_LOOK,
  RowForEach,
  RowList,
  Screen,
  ThreadPage,
  useMinute,
} from "@repo/ui-native";
import { type Href, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo } from "react";
import { useMemberPictures } from "../member-pictures.js";
import { LINK_OPENS, useOpenLink } from "../open-link.js";
import { useSheetAtHalf } from "../sheet-stack.js";
import {
  commentAgents,
  threadOpen,
  useCommentSettle,
  useTaskCommentsRead,
  useTaskCommentsRetry,
} from "../tasks/use-comments.js";
import {
  type PageElement,
  type PageSpot,
  usePageCommentStart,
} from "../tasks/use-page-comments.js";
import { useTaskOverview } from "../tasks/use-tasks.js";
import {
  COMMENT_ROUTE,
  CommentSheetBar,
  commentPath,
  fieldHead,
  quoteOf,
  useOpenCommentThread,
} from "./comment-screens.js";
import { CommentRow } from "./task-screens.js";

const PAGE_COMMENT_ROUTE = {
  NEW: "/task-comment/page",
  THREADS: "/task-comment/page-threads",
} as const;

const WORDS = {
  ADD_COMMENT: "Add a comment",
  WHOLE_PAGE: "The whole page",
  NONE: "No comments on this page",
  READING: readingWords("the comments"),
  UNREAD: readFailedWords("the comments"),
  TRY_AGAIN: "Try again",
} as const;

const NO_THREADS: readonly DescriptionCommentThread[] = [];

export interface CommentedPage {
  readonly taskId: string;
  readonly pageId: string;
  readonly version: number;
  readonly title: string;
}

export function useOpenNewPageComment(): (
  page: CommentedPage,
  element: PageElement | undefined,
) => void {
  const router = useRouter();

  return ({ taskId, pageId, version, title }, element) =>
    router.push({
      pathname: PAGE_COMMENT_ROUTE.NEW,
      params: { task: taskId, page: pageId, version: `${version}`, title, ...element },
    });
}

export function useOpenPageThreads(): (taskId: string, pageId: string) => void {
  const router = useRouter();

  return (taskId, pageId) =>
    router.push({ pathname: PAGE_COMMENT_ROUTE.THREADS, params: { task: taskId, page: pageId } });
}

export function NewPageCommentScreen() {
  const {
    task = "",
    page = "",
    version = "",
    title = "",
    path,
    quote = "",
    section = "",
  } = useLocalSearchParams<{
    task: string;
    page: string;
    version: string;
    title: string;
    path?: string;
    quote?: string;
    section?: string;
  }>();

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
      pathname: PAGE_COMMENT_ROUTE.NEW,
      params: {
        task,
        page,
        version,
        title,
        ...(path === undefined ? undefined : { path, quote, section }),
      },
    }),
    [task, page, version, title, path, quote, section],
  );

  return <NewPageComment taskId={task} spot={spot} title={title} field={field} />;
}

function NewPageComment({
  taskId,
  spot,
  title,
  field,
}: {
  readonly taskId: string;
  readonly spot: PageSpot;
  readonly title: string;
  readonly field: Href;
}) {
  const router = useRouter();
  const half = useSheetAtHalf();
  const overview = useTaskOverview(taskId);
  const openLink = useOpenLink(overview?.task.workspaceId, LINK_OPENS.OUT_OF_SHEET);
  const task = overview?.task.id ?? taskId;
  const start = usePageCommentStart(task, spot, field);
  const path = commentPath(overview);

  const send = (typed: string): boolean => {
    const threadId = start.send(typed);

    if (threadId === undefined) return false;
    router.replace({
      pathname: COMMENT_ROUTE.THREAD,
      params: { id: threadId, task, page: spot.pageId },
    });

    return true;
  };

  const composer = {
    placeholder: WORDS.ADD_COMMENT,
    autoFocus: true,
    words: start.words,
    onWords: start.onWords,
    sendable: start.sendable,
    onSend: send,
    head: fieldHead(start.pictures, start.note),
    onAdd: start.pictures.attach,
    onDropPictures: start.pictures.drop,
  };

  const heading =
    spot.element === undefined ? title.trim() || WORDS.WHOLE_PAGE : quoteOf(spot.element.quote);

  return (
    <>
      <CommentSheetBar path={path} half={half} />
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
    </>
  );
}

export function PageThreadsScreen() {
  const { task = "", page = "" } = useLocalSearchParams<{ task: string; page: string }>();
  const half = useSheetAtHalf();
  const now = useMinute();
  const overview = useTaskOverview(task);
  const comments = useTaskCommentsRead(overview?.task.id, page);
  const threads = heldValue(comments) ?? NO_THREADS;
  const retry = useTaskCommentsRetry(task, page);
  const settle = useCommentSettle(task);
  const openThread = useOpenCommentThread();

  const listed = useMemo(
    () => [...threads.filter(threadOpen), ...threads.filter((thread) => !threadOpen(thread))],
    [threads],
  );

  const pictureOf = useMemberPictures();

  const agents = useMemo(
    () => commentAgents([...(overview?.agents ?? []), ...(overview?.archived ?? [])]),
    [overview],
  );

  return (
    <>
      <CommentSheetBar path={commentPath(overview)} half={half} />
      <Screen clear={half}>
        <RowList
          look={LIST_LOOK.PLAIN}
          onSelect={(id) => openThread(task, id, page)}
          empty={
            listed.length > 0 ? undefined : comments.standing === HELD_STANDING.NEVER ? (
              <EmptyState title={WORDS.READING} symbol={GLYPH.COMMENT} loading />
            ) : comments.standing === HELD_STANDING.NEVER_FAILED ? (
              <EmptyState
                title={WORDS.UNREAD}
                symbol={GLYPH.FAILED}
                readFailed
                action={{ label: WORDS.TRY_AGAIN, onPress: retry, look: BUTTON_LOOK.BORDERED }}
              />
            ) : (
              <EmptyState title={WORDS.NONE} symbol={GLYPH.COMMENT} />
            )
          }
        >
          <RowForEach data={listed} keyOf={(thread) => thread.id}>
            {(thread) => (
              <CommentRow
                thread={thread}
                now={now}
                agents={agents}
                pictureOf={pictureOf}
                onSettle={comments.standing === HELD_STANDING.KEPT ? undefined : settle}
              />
            )}
          </RowForEach>
        </RowList>
      </Screen>
    </>
  );
}
