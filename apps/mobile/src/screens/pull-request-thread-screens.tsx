import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import type { ReviewThread } from "@repo/features/agent-wire";
import { CODE_ROW } from "@repo/features/code-fence";
import { DIFF_ROW } from "@repo/features/diff-hunks";
import { withPendingReplies } from "@repo/features/pending-review";
import {
  moreRepliesWords,
  PULL_REQUEST_READ_WORDS,
  THREAD_ACT_WORDS,
  THREAD_STATE_WORDS,
  threadLineSpan,
} from "@repo/features/pull-request-model";
import { PULL_REQUEST_ACTION } from "@repo/features/pull-request-write-wire";
import { threadLines } from "@repo/features/review-thread-lines";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  AskNote,
  BAR_TITLE,
  Composer,
  DiffExcerpt,
  EmptyState,
  type ExcerptRow,
  GLYPH,
  GlassDock,
  githubFace,
  glyphSymbol,
  PATH_PART,
  Screen,
  type ThreadMessage,
  ThreadPage,
  useColors,
  useComposerField,
} from "@repo/ui-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useNewestNote } from "../newest-note.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import { reactionMenu, reactionPills } from "../pull-requests/reaction-menu.js";
import {
  type PullRequestKey,
  type PullRequestWrites,
  usePullRequestParts,
  usePullRequestRetry,
  usePullRequestWrites,
} from "../pull-requests/use-pull-request.js";
import { useWordsLinkStandings } from "../tasks/use-link-standings.js";
import { useDictation } from "../use-dictation.js";

const NO_WORDS: readonly string[] = [];

const THREAD_PARTS = [PULL_REQUEST_PART.PULL_REQUEST, PULL_REQUEST_PART.CONVERSATION] as const;

const WORDS = {
  NO_THREAD: "This thread is no longer on the pull request.",
} as const;

function useRouteKey(): PullRequestKey {
  const {
    workspace = "",
    owner = "",
    name = "",
    number = "",
  } = useLocalSearchParams<{ workspace: string; owner: string; name: string; number: string }>();

  return { workspaceId: workspace, repository: `${owner}/${name}`, number: Number(number) };
}

function threadById(
  entries: readonly { readonly threads?: readonly ReviewThread[] | undefined }[],
  id: string,
): ReviewThread | undefined {
  for (const entry of entries) {
    const found = entry.threads?.find((thread) => thread.id === id);

    if (found !== undefined) return found;
  }

  return undefined;
}

function threadMessagesOf(
  thread: ReviewThread,
  writes: PullRequestWrites,
  pendingIds: ReadonlySet<string>,
): readonly ThreadMessage[] {
  return thread.comments.map((comment) => ({
    pending: pendingIds.has(comment.url),
    id: comment.url,
    writer: { ...githubFace(comment.by), agent: false },
    at: comment.at,
    words: comment.markdown ?? comment.body,
    typed: false,
    media: [],
    reactions: reactionPills(comment.subject, comment.reactions, writes, true),
    menu: [reactionMenu(comment.subject, comment.reactions, writes)],
  }));
}

function excerptRowsOf(thread: ReviewThread): readonly ExcerptRow[] | undefined {
  const lines = threadLines(thread);

  if (lines === undefined) return undefined;
  const own = new Set(lines.own);

  return lines.kept.map((row) => ({
    kind:
      row.kind === DIFF_ROW.ADDED || row.kind === DIFF_ROW.REMOVED ? row.kind : CODE_ROW.CONTEXT,
    text: row.text,
    lit: own.has(row),
    oldLine: row.oldLine,
    newLine: row.newLine,
  }));
}

export function PullRequestThreadScreen() {
  const key = useRouteKey();
  const { threadId = "" } = useLocalSearchParams<{ threadId: string }>();
  const colors = useColors();
  const openLink = useOpenLink(key.workspaceId);
  const parts = usePullRequestParts(key, THREAD_PARTS);
  const retry = usePullRequestRetry(key);
  const writes = usePullRequestWrites(key);
  const conversation = heldValue(parts.conversation)?.pullRequest ?? undefined;
  const path = [key.repository, `#${key.number}`];

  const drafts = conversation?.pendingReview?.drafts ?? [];

  const published =
    conversation === undefined ? undefined : threadById(conversation.conversation, threadId);

  const thread = published === undefined ? undefined : withPendingReplies(published, drafts);
  const pendingIds = new Set(drafts.map((draft) => draft.id));

  const lines = thread === undefined ? undefined : threadLineSpan(thread);
  const excerpt = thread === undefined ? undefined : excerptRowsOf(thread);
  const lastComment = published?.comments.at(-1);

  const more =
    thread === undefined || thread.more === 0 || lastComment === undefined
      ? undefined
      : { words: moreRepliesWords(thread.more), onPress: () => openInSafari(lastComment.url) };

  const linkStanding = useWordsLinkStandings(
    thread?.comments.map((comment) => comment.markdown ?? comment.body) ?? NO_WORDS,
    key.repository,
    key.workspaceId,
  );

  const field = useComposerField(
    (body) => writes.write({ action: PULL_REQUEST_ACTION.REPLY_TO_THREAD, threadId, body }),
    writes.pending !== undefined,
  );

  const dictated = useDictation(field.words, field.onWords);
  const note = useNewestNote([writes.note?.words, dictated.note]);

  const settle = () => {
    if (thread === undefined) return;

    void writes.write({
      action: thread.resolved
        ? PULL_REQUEST_ACTION.UNRESOLVE_THREAD
        : PULL_REQUEST_ACTION.RESOLVE_THREAD,
      threadId,
    });
  };

  const empty =
    conversation === undefined ? (
      parts.conversation.standing === HELD_STANDING.NEVER_FAILED ? (
        <EmptyState
          title={PULL_REQUEST_READ_WORDS.CONVERSATION_FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={() => void retry()}
        />
      ) : (
        <EmptyState
          title={PULL_REQUEST_READ_WORDS.READING_CONVERSATION}
          symbol={GLYPH.THREAD}
          loading
        />
      )
    ) : parts.conversation.standing === HELD_STANDING.KEPT ? (
      <EmptyState
        title={PULL_REQUEST_READ_WORDS.READING_CONVERSATION}
        symbol={GLYPH.THREAD}
        loading
      />
    ) : (
      <EmptyState title={WORDS.NO_THREAD} symbol={GLYPH.THREAD} />
    );

  return (
    <>
      <Stack.Screen
        options={{
          title: path.join(PATH_PART),
          headerTitleStyle: { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED },
        }}
      />
      {thread === undefined ? null : (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon={glyphSymbol(thread.resolved ? GLYPH.RESTORE : GLYPH.CHECK)}
            accessibilityLabel={
              thread.resolved ? THREAD_ACT_WORDS.REOPEN : THREAD_ACT_WORDS.RESOLVE
            }
            disabled={writes.pending !== undefined}
            onPress={settle}
          >
            {thread.resolved ? THREAD_ACT_WORDS.REOPEN : THREAD_ACT_WORDS.RESOLVE}
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      )}
      {thread === undefined ? (
        <Screen>{empty}</Screen>
      ) : (
        <GlassDock
          bar={
            <Composer
              placeholder={THREAD_ACT_WORDS.REPLY}
              {...field}
              dictation={dictated.dictation}
              head={note === undefined ? undefined : <AskNote words={note} />}
            />
          }
        >
          <Screen>
            <ThreadPage
              path={path}
              title={lines === undefined ? thread.path : `${thread.path} ${lines}`}
              messages={threadMessagesOf(thread, writes, pendingIds)}
              excerpt={excerpt === undefined ? undefined : <DiffExcerpt rows={excerpt} />}
              more={more}
              repository={key.repository}
              linkStanding={linkStanding}
              githubWords
              onOpenLink={openLink}
              standing={thread.resolved ? THREAD_STATE_WORDS.RESOLVED : undefined}
            />
          </Screen>
        </GlassDock>
      )}
    </>
  );
}
