import type { DescriptionCommentThread } from "@repo/features/description-comment-wire";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  BUTTON_LOOK,
  EmptyState,
  GLYPH,
  LIST_LOOK,
  RowForEach,
  RowList,
  Screen,
  TRY_AGAIN_WORDS,
} from "@repo/ui-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo } from "react";
import { useMemberPictures } from "../member-pictures.js";
import { useSheetAtHalf } from "../sheet-stack.js";
import {
  commentAgents,
  threadOpen,
  useCommentSettle,
  useTaskCommentsRead,
  useTaskCommentsRetry,
} from "../tasks/use-comments.js";
import type { PageElement } from "../tasks/use-page-comments.js";
import { useTaskOverview } from "../tasks/use-tasks.js";
import {
  COMMENT_ROUTE,
  CommentSheetBar,
  commentPath,
  useOpenCommentThread,
} from "./comment-screens.js";
import { CommentRow } from "./task-screens.js";

const PAGE_THREADS_ROUTE = "/task-comment/page-threads";

const WORDS = {
  NONE: "No comments on this page",
  READING: loadingWords("the comments"),
  UNREAD: readFailedWords("the comments"),
  TRY_AGAIN: TRY_AGAIN_WORDS,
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
      pathname: COMMENT_ROUTE.NEW,
      params: { task: taskId, page: pageId, version: `${version}`, title, ...element },
    });
}

export function useOpenPageThreads(): (taskId: string, pageId: string) => void {
  const router = useRouter();

  return (taskId, pageId) =>
    router.push({ pathname: PAGE_THREADS_ROUTE, params: { task: taskId, page: pageId } });
}

export function PageThreadsScreen() {
  const { task = "", page = "" } = useLocalSearchParams<{ task: string; page: string }>();
  const half = useSheetAtHalf();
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
