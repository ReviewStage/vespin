import {
  DESCRIPTION_COMMENT_BOUNDS,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { expect, it } from "vitest";
import {
  countBatches,
  listedThreads,
  mediaCommentStart,
  openThreadCount,
} from "./media-comments-model.js";

const MEDIA = { id: "picture", name: "The invite dialog.png" };

function thread(
  id: string,
  createdAt: number,
  status: DescriptionCommentThread["status"],
): DescriptionCommentThread {
  return {
    id,
    scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
    quote: MEDIA.name,
    media: { id: MEDIA.id, region: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } },
    section: "",
    status,
    entries: [],
    createdAt,
    updatedAt: createdAt,
    revision: 1,
  };
}

const newest = thread("newest", 3, DESCRIPTION_COMMENT_STATUS.OPEN);

const settled = thread("settled", 2, DESCRIPTION_COMMENT_STATUS.RESOLVED);

const oldest = thread("oldest", 1, DESCRIPTION_COMMENT_STATUS.OPEN);

it("starts a comment on the whole picture, under one key a resend repeats", () => {
  const start = mediaCommentStart(MEDIA, "key", "Ship it.", undefined);

  expect(start).toEqual({
    id: "key",
    clientKey: "key",
    media: { id: MEDIA.id },
    quote: MEDIA.name,
    words: "Ship it.",
  });
});

it("cuts a long caption to the quote the service takes", () => {
  const name = "a".repeat(DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS + 1);
  const start = mediaCommentStart({ id: MEDIA.id, name }, "key", "Ship it.", undefined);

  expect(start.quote).toHaveLength(DESCRIPTION_COMMENT_BOUNDS.MAX_QUOTE_CHARS);
});

it("lists open threads oldest first, pinned ones among them, and resolved ones when asked", () => {
  const threads = [newest, settled, oldest];

  expect(openThreadCount(threads)).toBe(2);
  expect(listedThreads(threads, false).listed).toEqual([oldest, newest]);
  expect(listedThreads(threads, true).listed).toEqual([settled]);
  expect(listedThreads([oldest], true)).toMatchObject({ listed: [oldest], showsResolved: false });
});

it("counts each picture once, in batches the service takes", () => {
  const most = DESCRIPTION_COMMENT_BOUNDS.MAX_COUNTED_MEDIA;
  const ids = Array.from({ length: most + 1 }, (_, at) => `picture-${at}`);

  expect(countBatches([...ids, "picture-0"]).map((batch) => batch.length)).toEqual([most, 1]);
  expect(countBatches([])).toEqual([]);
});
