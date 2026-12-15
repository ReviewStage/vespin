import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import type { PagePicked } from "@repo/features/page-pick";
import { PAGE_OWNER, type PagePlace, pagePlaceId } from "@repo/features/page-wire";
import { VERB } from "@repo/features/words";
import { workspaceOfSlug } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectWorkspaces } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  BUTTON_LOOK,
  DockedPane,
  EmptyState,
  GLYPH,
  glyphSymbol,
  Screen,
  SealedPage,
  TRY_AGAIN_WORDS,
  useSideRail,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useIsFocused, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { PAGE_NEWEST, usePageHtml } from "../agents/use-agent.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollowsOf } from "../host/live-follow.js";
import { openInSafari } from "../open-link.js";
import { usePageShownCount } from "../page-shown.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { useSurfaceOpen } from "../surface-open.js";
import { threadOpen, useTaskComments } from "../tasks/use-comments.js";
import { useFoundTask } from "../tasks/use-found-task.js";
import { pageMarks, threadsOn } from "../tasks/use-page-comments.js";
import { useTasksWorkspace } from "../tasks/use-tasks.js";
import { useOpenCommentThread } from "./comment-screens.js";
import { PageAskDock } from "./page-ask-dock.js";
import {
  type CommentedPage,
  useOpenNewPageComment,
  useOpenPageThreads,
} from "./page-comment-screens.js";

const PAGE_WORDS = {
  FAILED: "The page could not be read.",
  MORE: "More",
  TRY_AGAIN: TRY_AGAIN_WORDS,
  COMMENTS: "Comments",
  COMMENT_ON_PAGE: "Comment on page",
} as const;

function usePageCommenting(
  page: Omit<CommentedPage, "taskId" | "version"> & {
    readonly place: PagePlace | undefined;
    readonly version: number | undefined;
  },
) {
  const { place, pageId, version, title } = page;
  const taskId = place !== undefined && "taskId" in place ? place.taskId : undefined;
  const threads = useTaskComments(taskId, pageId);
  const openThread = useOpenCommentThread();
  const openNew = useOpenNewPageComment();
  const openList = useOpenPageThreads();
  const focused = useIsFocused();
  const marks = useMemo(() => pageMarks(threads), [threads, focused]);

  const commented =
    taskId === undefined || version === undefined ? undefined : { taskId, pageId, version, title };

  const onOpenMark = (path: string) => {
    const onIt = threadsOn(threads, path);
    const [only] = onIt;

    if (taskId === undefined || only === undefined) return;

    if (onIt.length === 1) openThread(taskId, only.id, pageId);
    else openList(taskId, pageId);
  };

  return {
    threads,
    open: threads.filter(threadOpen).length,
    marks,
    onOpenMark,
    onComment:
      taskId === undefined
        ? undefined
        : ({ path, quote, section }: PagePicked) => {
            if (commented !== undefined) openNew(commented, { path, quote, section });
          },
    onCommentPage: commented === undefined ? undefined : () => openNew(commented, undefined),
    onList: taskId === undefined ? undefined : () => openList(taskId, pageId),
  };
}

function usePageAddress(
  workspaceId: string | undefined,
  place: PagePlace | undefined,
  pageId: string,
): string | undefined {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const workspace = workspaces.find(({ id }) => id === workspaceId);

  if (workspace === undefined || place === undefined) return undefined;

  return linkOf({ kind: LINK_DESTINATION.PAGE, ...place, pageId }, workspace.slug ?? workspace.id);
}

type PageOpened = {
  readonly workspaceId: string | undefined;
  readonly place: PagePlace | undefined;
  readonly pageId: string;
  readonly version: number | undefined;
  readonly title: string;
  readonly chosenAsk?: string | undefined;
  readonly section?: string | undefined;
  readonly lost?: boolean;
  readonly seekAgain?: () => void;
};

export function openedVersion(version: string): number | undefined {
  return version === "" ? undefined : Number(version);
}

function samePlace(one: PagePlace, other: PagePlace): boolean {
  return pagePlaceId(one) === pagePlaceId(other) && "taskId" in one === "taskId" in other;
}

function heldPagesAt(state: AppStateSnapshot, place: PagePlace) {
  const pages = state[LIVE_READ.PAGES];

  return "taskId" in place
    ? pages[PAGE_OWNER.TASK][place.taskId]
    : pages[PAGE_OWNER.AGENT][place.agentId];
}

function useVersionOf(place: PagePlace | undefined, pageId: string, named: number | undefined) {
  const acts = useHostActs();
  const follows = named === undefined ? place : undefined;
  useLiveFollowsOf(follows === undefined ? [] : [follows], samePlace, (at) =>
    acts[ACT_KIND.TASKS_PAGES_FOLLOW](at),
  );

  const { data: held } = useQuery({
    ...appStateQuery,
    select: (state) => (follows === undefined ? undefined : heldPagesAt(state, follows)),
  });

  if (named !== undefined) return { version: named, missing: false };
  const pages = held?.rows;
  const newest = pages?.find(({ id }) => id === pageId)?.version;

  return {
    version: newest,
    missing: pages === undefined ? held?.failed === true : newest === undefined,
  };
}

export function PageScreen({
  workspaceId,
  place,
  pageId,
  version: asked,
  title,
  chosenAsk,
  section,
  lost = false,
  seekAgain,
}: PageOpened) {
  useSurfaceOpen(PRODUCT_SURFACE.PAGE, pageId);
  const { version, missing } = useVersionOf(place, pageId, asked);
  const readAt = version ?? (place === undefined ? undefined : PAGE_NEWEST);

  const html = usePageHtml(place, pageId, readAt);
  const { again: readAgain } = html;

  const again = () => {
    if (place === undefined) seekAgain?.();
    readAgain();
  };

  const read = "html" in html.read || !(missing || lost) ? html.read : { failed: true as const };
  const address = usePageAddress(workspaceId, place, pageId);
  const named = "title" in read && read.title !== "" ? read.title : title;
  const shown = usePageShownCount(asked !== undefined, "html" in read);

  const [drawn, setDrawn] = useState<number | undefined>(() =>
    "html" in read ? read.version : undefined,
  );

  if ("html" in read && read.version !== drawn) setDrawn(read.version);
  const comments = usePageCommenting({ place, pageId, version: drawn, title: named });
  const rail = useSideRail();

  const actions = [
    ...(comments.onCommentPage === undefined
      ? []
      : [
          {
            label: PAGE_WORDS.COMMENT_ON_PAGE,
            symbol: GLYPH.COMMENT,
            onPress: comments.onCommentPage,
          },
        ]),
    ...(address === undefined
      ? []
      : [
          {
            label: VERB.OPEN_IN_BROWSER,
            symbol: GLYPH.OPEN_EXTERNALLY,
            onPress: () => openInSafari(address),
          },
        ]),
  ];

  const failed = (
    <EmptyState
      title={PAGE_WORDS.FAILED}
      symbol={GLYPH.FAILED}
      readFailed
      action={{ label: PAGE_WORDS.TRY_AGAIN, onPress: again, look: BUTTON_LOOK.BORDERED }}
    />
  );

  return (
    <>
      <Stack.Screen options={{ title: named }} />
      {actions.length === 0 ? null : (
        <Stack.Toolbar placement="right">
          {comments.threads.length === 0 || comments.onList === undefined ? null : (
            <Stack.Toolbar.Button
              icon={glyphSymbol(GLYPH.COMMENT)}
              accessibilityLabel={PAGE_WORDS.COMMENTS}
              onPress={comments.onList}
            >
              {PAGE_WORDS.COMMENTS}
              {comments.open === 0 ? null : (
                <Stack.Toolbar.Badge>{`${comments.open}`}</Stack.Toolbar.Badge>
              )}
            </Stack.Toolbar.Button>
          )}
          {stackBarMenu({ label: PAGE_WORDS.MORE, symbol: GLYPH.MORE, choices: [], actions }, rail)}
        </Stack.Toolbar>
      )}
      {"failed" in read ? (
        <Screen>{failed}</Screen>
      ) : (
        <DockedPane
          dock={<PageAskDock workspaceId={workspaceId} pageId={pageId} chosen={chosenAsk} />}
        >
          <SealedPage
            html={"html" in read ? read.html : undefined}
            title={named}
            onLoaded={shown}
            section={section}
            marks={comments.marks}
            onComment={comments.onComment}
            onOpenMark={comments.onOpenMark}
          />
        </DockedPane>
      )}
    </>
  );
}

export function TaskPageScreen() {
  const {
    id = "",
    task = "",
    workspace = "",
    version = "",
    title = "",
    ask = "",
    section = "",
  } = useLocalSearchParams<{
    id: string;
    task: string;
    workspace: string;
    version: string;
    title: string;
    ask: string;
    section: string;
  }>();

  return (
    <TaskPage
      pageId={id}
      taskId={task}
      workspaceId={workspace === "" ? undefined : workspace}
      version={openedVersion(version)}
      title={title}
      chosenAsk={ask === "" ? undefined : ask}
      section={section === "" ? undefined : section}
    />
  );
}

function TaskPage({
  workspaceId: named,
  taskId,
  ...opened
}: Omit<PageOpened, "place"> & { readonly taskId: string }) {
  const chosen = useTasksWorkspace();
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data ?? [];
  const workspace = named === undefined ? chosen : workspaceOfSlug(workspaces, named);
  const found = useFoundTask(taskId, named ?? chosen?.id);

  const place = useMemo(
    () => (found.taskId === undefined ? undefined : { taskId: found.taskId }),
    [found.taskId],
  );

  return (
    <PageScreen
      {...opened}
      workspaceId={workspace?.id ?? chosen?.id}
      place={place}
      lost={found.taskId === undefined && found.standing !== HELD_STANDING.NEVER}
    />
  );
}
