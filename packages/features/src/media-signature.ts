import { sniffMediaType, startsLikePdf } from "@repo/wire/media";
import type { ConversationMediaType } from "./conversation-picture-wire.js";
import { INBOX_BOUNDS, INBOX_FILE_TYPE } from "./inbox-wire.js";
import { joinedBytes, mp4Skeleton, webmSkeleton } from "./video-signature.js";

export { type MeasuredMedia, measuredMedia, sniffMediaType, startsLikePdf } from "@repo/wire/media";

const SAMPLED_HEAD_BYTES = INBOX_BOUNDS.MAX_IMAGE_BYTES;

export type PostedFileType = ConversationMediaType | typeof INBOX_FILE_TYPE.PDF;

export function sniffPostedFileType(head: Uint8Array): PostedFileType | undefined {
  return sniffMediaType(head) ?? (startsLikePdf(head) ? INBOX_FILE_TYPE.PDF : undefined);
}

interface MediaSampler {
  readonly take: (chunk: Uint8Array) => void;
  readonly sample: () => Uint8Array;
}

export function mediaSampler(): MediaSampler {
  const head: Uint8Array[] = [];
  const skeletons = [mp4Skeleton(), webmSkeleton()];
  let heard = 0;

  const recognized = () => skeletons.find((each) => each.recognized());

  const take = (chunk: Uint8Array) => {
    for (const each of skeletons) each.take(chunk);
    const count = Math.min(SAMPLED_HEAD_BYTES - heard, chunk.byteLength);

    if (count > 0 && recognized() === undefined) head.push(chunk.slice(0, count));
    heard += count;
  };

  const sample = () => recognized()?.skeleton() ?? joinedBytes(head);

  return { take, sample };
}
