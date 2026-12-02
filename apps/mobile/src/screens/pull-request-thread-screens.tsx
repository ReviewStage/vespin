// pull-request-thread-screens.tsx -- a pull request's review thread on a screen of its own, pushed from its row in the conversation: its comments as a thread's messages, its file and lines as the heading, Resolve or Reopen in the bar, and the reply field docked at its foot; and a new comment on the pull request, its field docked under the pull request's title.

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
  wordsHandedBack,
} from "@repo/ui-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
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
import { useDictation } from "../use-dictation.js";

/** The parts these screens hold live: the pull request, for its title, and its conversation, for its threads. */
const THREAD_PARTS = [PULL_REQUEST_PART.PULL_REQUEST, PULL_REQUEST_PART.CONVERSATION] as const;

/** What the screens say beyond the thread's own words. */
const WORDS = {
  COMMENT: "Comment",
  NO_THREAD: "This thread is no longer on the pull request.",
} as const;

/** The pull request a route names, by its workspace, its repository's owner and name, and its number. */
function useRouteKey(): PullRequestKey {
  const {
    workspace = "",
    owner = "",
    name = "",
    number = "",
  } = useLocalSearchParams<{ workspace: string; owner: string; name: string; number: string }>();

  return { workspaceId: workspace, repository: `${owner}/${name}`, number: Number(number) };
}

/** The review thread of `threads` GitHub names by `id`, wherever a review holds it. */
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

/** A thread's comments as a thread's messages, oldest first: who wrote each by their GitHub face, when, the reader's own pending ones (`pendingIds`) tagged Pending, their words as written, and the reactions each wears, with Add reaction in its long press menu. */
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

/** The lines a thread is on as its excerpt draws them, its own range lit, as the panel's card draws its hunk (`threadLines`); none where its hunk does not read as a diff. Note that git's note on the line above it stands as context. */
function excerptRowsOf(thread: ReviewThread): readonly ExcerptRow[] | undefined {
  const lines = threadLines(thread);

  if (lines === undefined) return undefined;
  const own = new Set(lines.own);

  return lines.kept.map((row) => ({
    kind:
      row.kind === DIFF_ROW.ADDED || row.kind === DIFF_ROW.REMOVED ? row.kind : CODE_ROW.CONTEXT,
    text: row.text,
    lit: own.has(row),
  }));
}

/** A field's words held while it is written, sent once by `send` as Send took them out of the field, and laid back, ahead of anything typed since, where the send did not go. */
function useField(send: (body: string) => Promise<boolean>, busy: boolean) {
  const [words, setWords] = useState("");

  return {
    words,
    onWords: setWords,
    sendable: words.trim() !== "" && !busy,
    onSend: (typed: string) => {
      const body = typed.trim();

      if (body === "" || busy) return false;
      void send(body).then((went) => {
        if (!went) setWords((now) => wordsHandedBack(typed, now));
      });

      return true;
    },
  };
}

/**
 * One review thread of a pull request, by GitHub's id for it, pushed from
 * its row in the page's conversation, as a task's description thread is
 * pushed from its block: its comments as a thread's messages, each by who
 * wrote it on GitHub and in Markdown, its file and lines heading the page,
 * Resolved under them where it is, the bar's trailing button resolving it
 * or opening it again, and the reply field docked at its foot. A reply is
 * one change on GitHub on the member's own sign-in (`REPLY_TO_THREAD`), its
 * words taken out of the field as Send is pressed and laid back where GitHub
 * refused them, its refusal standing in the field's head in its own words. The thread is held live while the screen is in
 * front, so a reply or a resolve made anywhere lands on it.
 */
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

  // Note that the reader's pending replies on the thread stand last among its comments, tagged Pending, as the panel's card draws them.
  const thread = published === undefined ? undefined : withPendingReplies(published, drafts);
  const pendingIds = new Set(drafts.map((draft) => draft.id));

  const lines = thread === undefined ? undefined : threadLineSpan(thread);
  const excerpt = thread === undefined ? undefined : excerptRowsOf(thread);
  // Note that the replies left on GitHub open there, in Safari, from the last comment it published, never the reader's pending one, which has no page there yet, since the app's own link reading would take a pull request's address back to its page here.
  const lastComment = published?.comments.at(-1);

  const more =
    thread === undefined || thread.more === 0 || lastComment === undefined
      ? undefined
      : { words: moreRepliesWords(thread.more), onPress: () => openInSafari(lastComment.url) };

  const field = useField(
    (body) => writes.write({ action: PULL_REQUEST_ACTION.REPLY_TO_THREAD, threadId, body }),
    writes.pending !== undefined,
  );

  const dictated = useDictation(field.words, field.onWords);
  // Note that one pick holds the newest refusal, GitHub's or a dictation's, so an older one never hides why the last act did not go.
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
      // Note that a conversation the phone kept may hold only its newest entries, so a thread it lacks is read rather than said gone until the service answers.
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

/**
 * A new comment on a pull request, at the foot of its conversation, as
 * GitHub's own box stands there: the pull request's title heading the
 * page and the comment field docked under it, taking the keyboard. A send
 * is one change on GitHub on the member's own sign-in (`COMMENT`), which
 * goes back to the pull request once it went, the comment standing in its
 * conversation as the page reads it again; GitHub's refusal stands in the
 * field's head in its own words, the words kept.
 */
export function PullRequestCommentScreen() {
  const key = useRouteKey();
  const colors = useColors();
  const router = useRouter();
  const openLink = useOpenLink(key.workspaceId);
  const parts = usePullRequestParts(key, THREAD_PARTS);
  const writes = usePullRequestWrites(key);
  const title = heldValue(parts.pullRequest)?.pullRequest?.title ?? `#${key.number}`;
  const path = [key.repository, `#${key.number}`];

  const field = useField(
    (body) =>
      writes.write({ action: PULL_REQUEST_ACTION.COMMENT, body }).then((went) => {
        if (went) router.back();

        return went;
      }),
    writes.pending !== undefined,
  );

  const dictated = useDictation(field.words, field.onWords);
  // Note that one pick holds the newest refusal, GitHub's or a dictation's, so an older one never hides why the last act did not go.
  const note = useNewestNote([writes.note?.words, dictated.note]);

  return (
    <>
      <Stack.Screen
        options={{
          title: path.join(PATH_PART),
          headerTitleStyle: { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED },
        }}
      />
      <GlassDock
        bar={
          <Composer
            placeholder={WORDS.COMMENT}
            {...field}
            dictation={dictated.dictation}
            head={note === undefined ? undefined : <AskNote words={note} />}
          />
        }
      >
        <Screen>
          <ThreadPage
            path={path}
            title={title}
            messages={[]}
            repository={key.repository}
            onOpenLink={openLink}
          />
        </Screen>
      </GlassDock>
    </>
  );
}
