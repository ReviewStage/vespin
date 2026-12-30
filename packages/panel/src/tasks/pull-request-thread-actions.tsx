import type { ReviewThread } from "@repo/features/agent-wire";
import { THREAD_ACT_WORDS } from "@repo/features/pull-request-model";
import { PULL_REQUEST_ACTION } from "@repo/features/pull-request-write-wire";
import { BUTTON_SIZE, IconButton, Tooltip } from "@repo/ui";
import { CheckIcon, RotateCcwIcon } from "lucide-react";
import { createContext, type ReactNode, useContext, useRef } from "react";
import { DRAFT_PLACE, useDraft } from "../composer-drafts.js";
import {
  COMMENT_FIELD,
  COMMENT_MODE,
  CommentComposer,
  NO_REVIEW,
  overCommentBound,
} from "./comment-composer.js";
import { type HeldBodies, heldBodies } from "./comment-drafts.js";
import {
  PullRequestWriteNote,
  type PullRequestWrites,
  type ReadAgain,
  usePullRequestWrites,
} from "./pull-request-writes.js";

const THREAD_WORDS = THREAD_ACT_WORDS;

interface ThreadWrites {
  readonly onWritten: ReadAgain;
}

interface ThreadWritesHeld extends ThreadWrites {
  readonly edits: HeldBodies;
}

const ThreadWritesContext = createContext<ThreadWritesHeld | undefined>(undefined);

export function ThreadWritesProvider({
  value,
  children,
}: {
  value: ThreadWrites;
  children: ReactNode;
}): React.JSX.Element {
  const edits = useRef(heldBodies());

  return (
    <ThreadWritesContext
      value={{
        onWritten: value.onWritten,
        edits: edits.current,
      }}
    >
      {children}
    </ThreadWritesContext>
  );
}

export function useThreadWriting(): ThreadWritesHeld | undefined {
  return useContext(ThreadWritesContext);
}

export function noop(): void {}

export interface ThreadControls {
  readonly threadId: string;
  readonly writes: PullRequestWrites;
}

export function useThreadControls(thread: ReviewThread): ThreadControls | undefined {
  const writing = useThreadWriting();
  const writes = usePullRequestWrites(writing?.onWritten ?? noop);

  if (writing === undefined || thread.id === undefined) return undefined;

  return { threadId: thread.id, writes };
}

export function ThreadResolve({
  controls,
  resolved,
  onRefused,
}: {
  controls: ThreadControls | undefined;
  resolved: boolean;
  onRefused: () => void;
}): React.JSX.Element | null {
  if (controls === undefined) return null;
  const { threadId, writes } = controls;

  const action = resolved
    ? PULL_REQUEST_ACTION.UNRESOLVE_THREAD
    : PULL_REQUEST_ACTION.RESOLVE_THREAD;

  const label = resolved ? THREAD_WORDS.REOPEN : THREAD_WORDS.RESOLVE;

  return (
    <Tooltip label={label}>
      <IconButton
        size={BUTTON_SIZE.COMPACT}
        icon={resolved ? <RotateCcwIcon /> : <CheckIcon />}
        label={label}
        disabled={writes.pending !== undefined && writes.pending !== action}
        busy={writes.pending === action}
        busyLabel={resolved ? THREAD_WORDS.REOPENING : THREAD_WORDS.RESOLVING}
        onClick={() =>
          void writes.write({ action, threadId }).then((outcome) => {
            if (!outcome.done) onRefused();
          })
        }
      />
    </Tooltip>
  );
}

function ReplyBox({ controls }: { controls: ThreadControls }): React.JSX.Element {
  const { threadId, writes } = controls;
  const { draft, update } = useDraft({ kind: DRAFT_PLACE.REVIEW_REPLY, threadId });
  const words = draft.text;
  const out = writes.pending;
  const sending = out === PULL_REQUEST_ACTION.REPLY_TO_THREAD;
  const blank = words.trim() === "" || overCommentBound(words);

  const send = () => {
    const body = words.trim();

    if (blank || out !== undefined) return;
    void writes.write({ action: PULL_REQUEST_ACTION.REPLY_TO_THREAD, threadId, body }, () =>
      update((was) => (was.text === words ? { ...was, text: "" } : was)),
    );
  };

  return (
    <CommentComposer
      mode={COMMENT_MODE.REPLY}
      field={{
        kind: COMMENT_FIELD.MARKDOWN,
        label: THREAD_WORDS.REPLY,
        placeholder: THREAD_WORDS.REPLY,
        value: words,
        onChange: (text) => update((was) => ({ ...was, text })),
        onSubmit: send,
        busy: out !== undefined,
      }}
      review={NO_REVIEW}
      send={{
        label: THREAD_WORDS.REPLY,
        empty: blank,
        held: out !== undefined && !sending,
        busy: sending,
        busyLabel: THREAD_WORDS.REPLYING,
      }}
    />
  );
}

export function ThreadReply({
  controls,
}: {
  controls: ThreadControls | undefined;
}): React.JSX.Element | null {
  if (controls === undefined) return null;

  return (
    <div className="pull-request-thread-actions flex flex-col gap-control-gap px-list-inset pb-list-inset">
      <ReplyBox controls={controls} />
      <PullRequestWriteNote writes={controls.writes} className="pull-request-thread-note" />
    </div>
  );
}
