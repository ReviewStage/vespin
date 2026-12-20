import type { AgentAttachment } from "@repo/features/agent-wire";
import {
  type DescriptionCommentStart,
  type MediaRegion,
  mediaRegionSchema,
} from "@repo/features/description-comment-wire";
import type { DescriptionCommentsControl } from "@repo/ui/description-comments";
import { useAsyncAction } from "@repo/ui/use-async-action";
import { useSelector } from "@tanstack/react-store";
import { Schema } from "effect";
import { useMemo } from "react";
import { keptLines } from "../composer-drafts.js";
import {
  editHeld,
  type PendingComment,
  removeHeld,
  sendReview,
  type ThreadReview,
  useHeldEdits,
} from "./page-review.js";

export const MEDIA_REVIEW_LEAD = "Sent as you to the agent that showed the picture.";

interface HeldMediaComment extends PendingComment {
  readonly mediaId: string;
  readonly quote: string;
  readonly region?: MediaRegion;
  readonly timestampMs?: number;
}

interface MediaCommentHeld {
  readonly region?: MediaRegion | undefined;
  readonly timestampMs?: number | undefined;
  readonly words: string;
  readonly attachments: readonly AgentAttachment[];
}

export interface MediaReviewControl extends ThreadReview<HeldMediaComment> {
  readonly hold: (comment: MediaCommentHeld) => void;
}

const keptHeldSchema = Schema.Struct({
  mediaId: Schema.String,
  clientKey: Schema.String,
  quote: Schema.String,
  region: Schema.optionalKey(mediaRegionSchema),
  timestampMs: Schema.optionalKey(Schema.Number),
  reply: Schema.optionalKey(Schema.Struct({ threadId: Schema.String, quote: Schema.String })),
  words: Schema.String,
  landed: Schema.optionalKey(Schema.Literal(true)),
});

const reviewLines = keptLines<HeldMediaComment, typeof keptHeldSchema.Type>({
  key: "app.mediaReviews",
  kept: keptHeldSchema,
  toKept: ({ attachments: _files, element: _element, reply, region, timestampMs, ...rest }) => ({
    ...rest,
    ...(reply === undefined
      ? undefined
      : { reply: { threadId: reply.threadId, quote: reply.quote } }),
    ...(region === undefined ? undefined : { region }),
    ...(timestampMs === undefined ? undefined : { timestampMs }),
  }),
  fromKept: (kept) => ({ ...kept, element: undefined, attachments: [] }),
  idOf: (kept) => kept.clientKey,
});

function startOf(comment: HeldMediaComment): DescriptionCommentStart {
  return {
    id: comment.clientKey,
    clientKey: comment.clientKey,
    media: {
      id: comment.mediaId,
      ...(comment.region === undefined ? undefined : { region: comment.region }),
      ...(comment.timestampMs === undefined ? undefined : { timestampMs: comment.timestampMs }),
    },
    quote: comment.quote,
    words: comment.words,
    ...(comment.attachments.length === 0 ? undefined : { attachments: comment.attachments }),
  };
}

export function useMediaReview(
  control: DescriptionCommentsControl | undefined,
  mediaId: string | undefined,
  quote: string,
): MediaReviewControl {
  const all = useSelector(reviewLines.store);
  const setAll = reviewLines.set;
  const sends = useAsyncAction<true>(() => true);
  const { editing, markEditing } = useHeldEdits();

  const held = useMemo(
    () => (mediaId === undefined ? [] : all.filter((comment) => comment.mediaId === mediaId)),
    [all, mediaId],
  );

  const add = (comment: Omit<HeldMediaComment, "mediaId" | "quote" | "element">) => {
    if (mediaId !== undefined) {
      setAll((now) => [...now, { ...comment, mediaId, quote, element: undefined }]);
    }
  };

  const send = async (summary: string): Promise<boolean> => {
    if (control === undefined || mediaId === undefined || editing) return false;
    const words = summary.trim();

    const last: HeldMediaComment[] =
      words === ""
        ? []
        : [
            {
              mediaId,
              quote,
              clientKey: crypto.randomUUID(),
              element: undefined,
              words,
              attachments: [],
            },
          ];

    const comments = [...held, ...last];

    if (comments.length === 0) return false;

    return sends.run(async () => {
      if (last.length > 0) setAll((now) => [...now, ...last]);

      const sent = await sendReview(control, comments, startOf, (clientKey) =>
        setAll((now) =>
          now.map((comment) =>
            comment.clientKey === clientKey ? { ...comment, landed: true } : comment,
          ),
        ),
      );

      if (!sent) return true;
      const keys = new Set(comments.map((comment) => comment.clientKey));
      setAll((now) => now.filter((comment) => !keys.has(comment.clientKey)));

      return undefined;
    });
  };

  return {
    held,
    landed: held.some((comment) => comment.landed === true),
    sending: sends.running,
    failed: sends.refusal === true,
    hold: ({ region, timestampMs, words, attachments }) =>
      add({
        clientKey: crypto.randomUUID(),
        ...(region === undefined ? undefined : { region }),
        ...(timestampMs === undefined ? undefined : { timestampMs }),
        words,
        attachments,
      }),
    holdReply: (thread, words, attachments) => {
      if (thread.media === undefined || mediaId === undefined) return false;
      add({
        clientKey: crypto.randomUUID(),
        reply: { threadId: thread.id, quote: thread.quote },
        words,
        attachments,
      });

      return true;
    },
    edit: (clientKey, words, attachments) => editHeld(reviewLines, clientKey, words, attachments),
    remove: (clientKey) => removeHeld(reviewLines, clientKey),
    discard: () => {
      sends.clear();
      setAll((now) => now.filter((comment) => comment.mediaId !== mediaId));
    },
    send,
    editing,
    markEditing,
  };
}
