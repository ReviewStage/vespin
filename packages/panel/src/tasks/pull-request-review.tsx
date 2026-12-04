import {
  DISCARD_REVIEW_WORDS,
  REVIEW_EVENT_WORDS,
  REVIEW_SUBMIT_WORDS,
  reviewSubmitLead,
} from "@repo/features/pull-request-model";
import {
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_BOUNDS,
  REVIEW_EVENT,
  type ReviewEvent,
} from "@repo/features/pull-request-write-wire";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  ChoiceList,
  type ChoiceOption,
  CONFIRM_LOSS,
  ConfirmDialog,
  type DialogQuestion,
  useConfirmDialog,
} from "@repo/ui";
import { CONFIRM_STAGE } from "@repo/ui/confirm-state";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { useState } from "react";
import { confirmFailure } from "../failure-report.js";
import { overCommentBound } from "./comment-editor.js";
import type { PendingReview } from "./line-comment.js";
import { PullRequestWriteNote, type PullRequestWrites } from "./pull-request-writes.js";
import {
  type PendingItem,
  REVIEW_PANEL_WORDS,
  ReviewPress,
  type ReviewWords,
} from "./review-panel.js";
import { TaskMentions } from "./task-mentions.js";

const REVIEW_WORDS: ReviewWords = {
  open: REVIEW_SUBMIT_WORDS.REVIEW,
  openWith: (count) => `Review, ${REVIEW_PANEL_WORDS.pending(count)}`,
  title: REVIEW_PANEL_WORDS.TITLE,
  lead: reviewSubmitLead,
  body: REVIEW_PANEL_WORDS.BODY,
  placeholder: REVIEW_SUBMIT_WORDS.OPTIONAL_PLACEHOLDER,
  send: "Submit review",
  sending: "Submitting review",
};

const EVENTS_LEGEND = "What the review says";

const DISCARD_QUESTION: DialogQuestion = {
  title: DISCARD_REVIEW_WORDS.QUESTION,
  body: DISCARD_REVIEW_WORDS.MESSAGE,
  verb: DISCARD_REVIEW_WORDS.ACT,
  running: "Discarding",
  loss: CONFIRM_LOSS.IRREVERSIBLE,
  replayUnmasked: true,
};

const EVENT_OPTIONS = [
  { value: REVIEW_EVENT.COMMENT, label: REVIEW_EVENT_WORDS[REVIEW_EVENT.COMMENT] },
  { value: REVIEW_EVENT.APPROVE, label: REVIEW_EVENT_WORDS[REVIEW_EVENT.APPROVE] },
  {
    value: REVIEW_EVENT.REQUEST_CHANGES,
    label: REVIEW_EVENT_WORDS[REVIEW_EVENT.REQUEST_CHANGES],
  },
] as const satisfies readonly ChoiceOption<ReviewEvent>[];

function placeholderOf(event: ReviewEvent): string {
  return event === REVIEW_EVENT.REQUEST_CHANGES
    ? REVIEW_SUBMIT_WORDS.CHANGES_PLACEHOLDER
    : REVIEW_SUBMIT_WORDS.OPTIONAL_PLACEHOLDER;
}

export function PullRequestReview({
  writes,
  pending,
  pendingItems,
}: {
  writes: PullRequestWrites;
  pending: PendingReview;
  pendingItems?: readonly PendingItem[] | undefined;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [event, setEvent] = useState<ReviewEvent>(REVIEW_EVENT.COMMENT);
  const [body, setBody] = useState("");

  const discarding = useConfirmDialog(
    { subject: pending != null, surfaceOpen: open },
    writes.confirmAct({ action: PULL_REQUEST_ACTION.DISCARD_REVIEW }),
    confirmFailure(FAILURE_SURFACE.PULL_REQUEST_REVIEW_DISCARD),
  );

  const sending = writes.pending !== undefined || discarding.stage !== CONFIRM_STAGE.RESTING;

  return (
    <TaskMentions value={undefined}>
      <ReviewPress
        className="pull-request-review"
        words={{ ...REVIEW_WORDS, placeholder: placeholderOf(event) }}
        count={pending?.comments ?? 0}
        open={open}
        onOpen={setOpen}
        draft={{
          body,
          setBody,
          over: overCommentBound(body),
          maxLength: PULL_REQUEST_WRITE_BOUNDS.MAX_BODY_CHARS,
        }}
        sending={sending}
        pending={pendingItems}
        choices={
          <ReplayUnmask>
            <ChoiceList<ReviewEvent>
              legend={EVENTS_LEGEND}
              options={EVENT_OPTIONS}
              value={[event]}
              disabled={writes.pending !== undefined}
              onChange={([next]) => {
                if (next !== undefined) setEvent(next);
              }}
            />
          </ReplayUnmask>
        }
        note={<PullRequestWriteNote writes={writes} className="pull-request-review-note" />}
        onDiscard={pending == null ? undefined : discarding.ask}
        onSent={(done) =>
          writes.write(
            { action: PULL_REQUEST_ACTION.SUBMIT_REVIEW, event, body: body.trim() },
            () => {
              setEvent(REVIEW_EVENT.COMMENT);
              done();
            },
          )
        }
      />
      <ConfirmDialog open confirm={discarding} question={DISCARD_QUESTION} />
    </TaskMentions>
  );
}
