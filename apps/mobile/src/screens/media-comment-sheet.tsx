import {
  COMMENT_ACT,
  COMMENT_ACT_WORDS,
  commentActs,
  threadComments,
} from "@repo/features/description-comment-model";
import type {
  DescriptionCommentEntry,
  DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { loadingWords, readFailedWords } from "@repo/features/words";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import { descriptionCommentsQuery, useHeld, useLiveRead } from "@repo/host/react";
import {
  BUTTON_LOOK,
  type CommentedMedia,
  CommentRepliesPress,
  CommentThreadHead,
  Composer,
  ElevatedGround,
  EmptyState,
  GLYPH,
  GlassDock,
  type Keeping,
  KeepingProvider,
  ROW_ACTION_TONE,
  Screen,
  StackSideInset,
  type ThreadMessage,
  ThreadPage,
  TRY_AGAIN_WORDS,
  useColors,
} from "@repo/ui-native";
import { type ReactNode, startTransition, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";
import { useKeeping } from "../keeping.js";
import { useChosenWorkspaceId, useMemberPictures } from "../member-pictures.js";
import { useOpenLink } from "../open-link.js";
import {
  MediaCommentsView,
  pictureViewerModule,
  type ShownMedia,
} from "../picture-viewer-module.js";
import { LinkWorkspace } from "../tasks/link-standings.js";
import { listedThreads, openThreadCount } from "../tasks/media-comments-model.js";
import { useAgentRowsOf } from "../tasks/task-windows.js";
import {
  type CommentAgent,
  commentAgents,
  threadMessages,
  threadOpen,
  useCommentReactions,
  useCommentSettle,
  useMediaCommentStart,
  useThreadsMedia,
} from "../tasks/use-comments.js";
import { useMediaCommentCounts } from "../tasks/use-media-comment-counts.js";
import { useCommentField, useCommentThreadPane, useReaderId } from "./comment-thread-pane.js";

const WORDS = {
  ADD_COMMENT: "Add a comment",
  RESOLVE: "Resolve",
  REOPEN: "Reopen",
  RESOLVED: "Resolved",
  SHOW_OPEN: "Show open comments",
  SHOW_RESOLVED: "Show resolved comments",
  READING: loadingWords("the comments"),
  UNREAD: readFailedWords("the comments"),
} as const;

const NO_THREADS: readonly DescriptionCommentThread[] = [];

const SHEET_BAR = 0;

const styles = StyleSheet.create({
  away: { position: "absolute", top: 0, left: 0 },
  fill: { flex: 1 },
});

interface SheetOpening {
  readonly open: boolean;
  readonly times: number;
}

const NEVER_OPENED: SheetOpening = { open: false, times: 0 };

function agentWriters(threads: readonly DescriptionCommentThread[]): readonly string[] {
  return [
    ...new Set(
      threads.flatMap(({ entries }) =>
        entries.flatMap(({ writer }) =>
          "agentId" in writer && writer.agentId !== undefined ? [writer.agentId] : [],
        ),
      ),
    ),
  ];
}

function useCommentAgents(
  threads: readonly DescriptionCommentThread[],
): ReadonlyMap<string, CommentAgent> {
  const ids = useMemo(() => agentWriters(threads), [threads]);
  const agents = useAgentRowsOf(ids);

  return useMemo(() => commentAgents(agents.map((agent) => ({ agent }))), [agents]);
}

function useComposerAsk(opening: SheetOpening, empty: boolean | undefined): number {
  const [ask, setAsk] = useState(0);
  const [answered, setAnswered] = useState(opening.open ? opening.times - 1 : opening.times);

  if (answered !== opening.times && (!opening.open || empty !== undefined)) {
    setAnswered(opening.times);

    if (opening.open && empty === true) setAsk(ask + 1);
  }

  return ask;
}

interface SheetPart {
  readonly media: CommentedMedia;
  readonly agents: ReadonlyMap<string, CommentAgent>;
  readonly repository: null;
  readonly onOpenLink: (address: string) => void;
}

function ThreadsUnread({
  media,
  failed,
}: {
  readonly media: CommentedMedia;
  readonly failed: boolean;
}) {
  const { retry } = useLiveRead(descriptionCommentsQuery({ mediaId: media.id }, { rests: true }));

  if (!failed) return <EmptyState title={WORDS.READING} symbol={GLYPH.COMMENT} loading />;

  return (
    <EmptyState
      title={WORDS.UNREAD}
      symbol={GLYPH.COMMENT}
      readFailed
      action={{ label: TRY_AGAIN_WORDS, onPress: retry, look: BUTTON_LOOK.BORDERED }}
    />
  );
}

function MediaThreads({
  media,
  agents,
  repository,
  onOpenLink,
  comments,
  opening,
  onOpenThread,
}: SheetPart & {
  readonly comments: HeldRead<readonly DescriptionCommentThread[]>;
  readonly opening: SheetOpening;
  readonly onOpenThread: (threadId: string) => void;
}) {
  const known = heldValue(comments);
  const threads = known ?? NO_THREADS;
  const [resolvedAsked, setResolvedAsked] = useState(false);

  const { open, resolved, listed, showsResolved } = useMemo(
    () => listedThreads(threads, resolvedAsked),
    [threads, resolvedAsked],
  );

  const start = useMediaCommentStart(media);

  const field = useCommentField(start, (typed) => {
    const sent = start.send(typed);

    if (sent) setResolvedAsked(false);

    return sent;
  });

  const files = useThreadsMedia(listed);
  const pictureOf = useMemberPictures();
  const readerId = useReaderId();
  const reacting = useCommentReactions(undefined, listed, readerId);
  const settle = useCommentSettle(undefined);
  const settles = comments.standing !== HELD_STANDING.KEPT;
  const focusAsk = useComposerAsk(opening, known === undefined ? undefined : open.length === 0);

  const messages = listed.flatMap((thread): readonly ThreadMessage[] => {
    const menuOf = (entry: DescriptionCommentEntry) => [
      ...(settles
        ? [
            [
              {
                label: threadOpen(thread) ? WORDS.RESOLVE : WORDS.REOPEN,
                symbol: threadOpen(thread) ? GLYPH.RESOLVED : GLYPH.RESTORE,
                tone: ROW_ACTION_TONE.NEUTRAL,
                onPress: () => settle(thread),
              },
            ],
          ]
        : []),
      ...(commentActs(thread, entry, readerId).includes(COMMENT_ACT.EDIT)
        ? [
            [
              {
                label: COMMENT_ACT_WORDS[COMMENT_ACT.EDIT],
                symbol: GLYPH.EDIT,
                tone: ROW_ACTION_TONE.NEUTRAL,
                onPress: () => onOpenThread(thread.id),
              },
            ],
          ]
        : []),
    ];

    const drawn = threadMessages(thread, agents, pictureOf, files, menuOf, reacting.offersOf);
    const [first] = drawn.messages;

    return first === undefined
      ? []
      : [
          {
            ...first,
            after: undefined,
            held: (
              <CommentRepliesPress
                count={threadComments(thread).length - 1}
                onPress={() => onOpenThread(thread.id)}
              />
            ),
          },
        ];
  });

  return (
    <>
      <GlassDock bar={<Composer placeholder={WORDS.ADD_COMMENT} focusAsk={focusAsk} {...field} />}>
        {known === undefined ? (
          <Screen clear>
            <ThreadsUnread
              media={media}
              failed={comments.standing === HELD_STANDING.NEVER_FAILED}
            />
          </Screen>
        ) : (
          <ThreadPage
            key={`${showsResolved}`}
            quoted
            clear
            bar={SHEET_BAR}
            title={media.name}
            messages={messages}
            repository={repository}
            onOpenLink={onOpenLink}
            more={
              resolved.length === 0
                ? undefined
                : {
                    words: showsResolved ? WORDS.SHOW_OPEN : WORDS.SHOW_RESOLVED,
                    onPress: () => setResolvedAsked(!showsResolved),
                  }
            }
          />
        )}
      </GlassDock>
      {reacting.sheet}
    </>
  );
}

function MediaThread({
  media,
  agents,
  repository,
  onOpenLink,
  thread,
  settles,
  onBack,
}: SheetPart & {
  readonly thread: DescriptionCommentThread;
  readonly settles: boolean;
  readonly onBack: () => void;
}) {
  const own = useMemo(() => [thread], [thread]);
  const files = useThreadsMedia(own);
  const settle = useCommentSettle(undefined);

  const { drawn, bar, asks } = useCommentThreadPane({
    taskId: undefined,
    threadId: thread.id,
    thread,
    agents,
    media: files,
    link: undefined,
    onThreadGone: onBack,
  });

  return (
    <View style={styles.fill}>
      <CommentThreadHead
        act={settles ? (threadOpen(thread) ? WORDS.RESOLVE : WORDS.REOPEN) : undefined}
        onAct={() => settle(thread)}
        onBack={onBack}
      />
      <GlassDock bar={bar}>
        <ThreadPage
          quoted
          clear
          bar={SHEET_BAR}
          title={media.name}
          opening={drawn?.opening}
          messages={drawn?.messages ?? []}
          repository={repository}
          onOpenLink={onOpenLink}
          standing={threadOpen(thread) ? undefined : WORDS.RESOLVED}
        />
      </GlassDock>
      {asks}
    </View>
  );
}

function MediaComments({
  media,
  comments,
  opening,
  onOpenLink,
}: {
  readonly media: CommentedMedia;
  readonly comments: HeldRead<readonly DescriptionCommentThread[]>;
  readonly opening: SheetOpening;
  readonly onOpenLink: (address: string) => void;
}) {
  const [threadId, setThreadId] = useState<string | undefined>(undefined);
  const threads = heldValue(comments) ?? NO_THREADS;
  const thread = threads.find((each) => each.id === threadId);
  const agents = useCommentAgents(threads);
  const part = { media, agents, repository: null, onOpenLink } as const;

  return thread === undefined ? (
    <MediaThreads {...part} comments={comments} opening={opening} onOpenThread={setThreadId} />
  ) : (
    <MediaThread
      key={thread.id}
      {...part}
      thread={thread}
      settles={comments.standing !== HELD_STANDING.KEPT}
      onBack={() => setThreadId(undefined)}
    />
  );
}

function SheetSurround({ children }: { readonly children: ReactNode }) {
  const { bottom } = useSafeAreaInsets();
  const insets = useMemo(() => ({ top: 0, left: 0, right: 0, bottom }), [bottom]);

  return (
    <SafeAreaInsetsContext.Provider value={insets}>
      <StackSideInset>{children}</StackSideInset>
    </SafeAreaInsetsContext.Provider>
  );
}

function useSheetKeeping(): Keeping {
  const keeping = useKeeping();

  return useMemo(
    () => ({
      ...keeping,
      view: (pictures, index) =>
        keeping.view(
          pictures.map((picture) => ({ ...picture, media: undefined })),
          index,
        ),
    }),
    [keeping],
  );
}

function ViewerComments({
  shown,
  opening,
}: {
  readonly shown: ShownMedia;
  readonly opening: SheetOpening;
}) {
  const colors = useColors();
  const keeping = useSheetKeeping();
  const workspaceId = useChosenWorkspaceId();
  const openLink = useOpenLink(workspaceId);
  const { viewer, id, name } = shown;
  const media = useMemo(() => (id === null ? undefined : { id, name: name ?? "" }), [id, name]);

  const comments = useHeld(
    descriptionCommentsQuery(media === undefined ? undefined : { mediaId: media.id }),
  );

  const known = media === undefined ? undefined : heldValue(comments);

  const counts = useMediaCommentCounts(
    shown.mediaIds,
    media === undefined || known === undefined
      ? undefined
      : { id: media.id, open: openThreadCount(known) },
  );

  const openOut = (address: string) =>
    void pictureViewerModule.close(viewer).then(() => openLink(address));

  return (
    <MediaCommentsView
      viewer={viewer}
      counts={counts}
      ground={colors.GROUND}
      grabber={colors.CHIP_EDGE_STRONG}
      layoutRoot
      style={styles.away}
    >
      <View style={styles.fill} collapsable={false}>
        <SheetSurround>
          <KeepingProvider keeping={keeping}>
            <LinkWorkspace id={workspaceId}>
              {media === undefined ? null : (
                <MediaComments
                  key={media.id}
                  media={media}
                  comments={comments}
                  opening={opening}
                  onOpenLink={openOut}
                />
              )}
            </LinkWorkspace>
          </KeepingProvider>
        </SheetSurround>
      </View>
    </MediaCommentsView>
  );
}

export function MediaCommentSheet() {
  const [shown, setShown] = useState<ShownMedia | undefined>(undefined);
  const [opening, setOpening] = useState(NEVER_OPENED);

  useEffect(() => {
    const heard = [
      pictureViewerModule.addListener("onShown", (next) => startTransition(() => setShown(next))),
      pictureViewerModule.addListener("onComments", ({ open }) =>
        setOpening((was) => ({ open, times: open ? was.times + 1 : was.times })),
      ),
      pictureViewerModule.addListener("onClosed", ({ viewer }) => {
        setShown((was) => (was?.viewer === viewer ? undefined : was));
        setOpening(NEVER_OPENED);
      }),
    ];

    return () => {
      for (const each of heard) each.remove();
    };
  }, []);

  if (shown === undefined) return null;

  return (
    <ElevatedGround>
      <ViewerComments key={shown.viewer} shown={shown} opening={opening} />
    </ElevatedGround>
  );
}
