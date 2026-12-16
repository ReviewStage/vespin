// @vitest-environment jsdom

import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { useHeldUnread, useUnreadListed } from "./unread-listing.js";

const READER = "reader";

const REPLIED_AT = 2_000;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

function thread(
  id: string,
  readThrough: number,
  status: DescriptionCommentThread["status"] = DESCRIPTION_COMMENT_STATUS.OPEN,
): DescriptionCommentThread {
  return {
    id,
    scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
    quote: "Rollout window",
    section: "Plan",
    status,
    entries: [
      {
        id: `${id}-comment`,
        kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
        writer: { actor: DESCRIPTION_COMMENT_ACTOR.AGENT },
        at: REPLIED_AT,
      },
    ],
    createdAt: REPLIED_AT,
    updatedAt: REPLIED_AT,
    revision: 1,
    readThrough,
  };
}

let seen: ReadonlySet<string> = new Set();

function Probe({
  threads,
  holding,
  reader,
}: {
  threads: readonly DescriptionCommentThread[];
  holding: boolean;
  reader: string;
}): null {
  seen = useHeldUnread(threads, reader, holding);

  return null;
}

function held(
  threads: readonly DescriptionCommentThread[],
  holding: boolean,
  reader = READER,
): string[] {
  if (root === undefined) {
    const host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }

  act(() => root?.render(createElement(Probe, { threads, holding, reader })));

  return [...seen].sort();
}

test("a thread unread when first shown stays held once it is read, until the hold ends", () => {
  expect(held([thread("a", 1_000), thread("b", 3_000)], true)).toEqual(["a"]);
  expect(held([thread("a", 3_000), thread("b", 3_000)], true)).toEqual(["a"]);
  expect(held([thread("a", 3_000), thread("b", 3_000)], false)).toEqual([]);
});

test("a thread that turns unread after the list first showed it joins the hold", () => {
  expect(held([thread("a", 3_000)], true)).toEqual([]);
  expect(held([thread("a", 1_000)], true)).toEqual(["a"]);
});

test("another reader starts with nothing held from the one before", () => {
  expect(held([thread("a", 1_000)], true)).toEqual(["a"]);
  expect(held([thread("a", 3_000)], true, "another")).toEqual([]);
});

let counted: number | undefined;

function CountProbe({ threads }: { threads: readonly DescriptionCommentThread[] }): null {
  const open = threads.filter((each) => each.status === DESCRIPTION_COMMENT_STATUS.OPEN);
  counted = useUnreadListed(threads, open, READER, true).count;

  return null;
}

test("Unread counts zero, rather than going missing, when every thread is resolved", () => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const threads = [thread("a", 1_000, DESCRIPTION_COMMENT_STATUS.RESOLVED)];
  act(() => root?.render(createElement(CountProbe, { threads })));

  expect(counted).toBe(0);
});
