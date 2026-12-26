import { describe, expect, it } from "vitest";
import {
  commentRecipients,
  commentThreadPlace,
  ownsCommentThread,
  threadLookSends,
  threadUnread,
  unreadOpenThreads,
} from "./description-comment-model.js";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentEntry,
  type DescriptionCommentThread,
} from "./description-comment-wire.js";
import { READ_MARK } from "./read-mark.js";

const READER = "reader";

const READ_THROUGH = 2_000;

const THREAD: DescriptionCommentThread = {
  id: "8a3f0c1e-5b6d-4e2f-9a7b-1c2d3e4f5a6b",
  scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
  quote: "Rollout window",
  section: "Plan",
  status: DESCRIPTION_COMMENT_STATUS.OPEN,
  entries: [],
  createdAt: 1_000,
  updatedAt: 1_000,
  revision: 1,
  readThrough: READ_THROUGH,
  markedUnread: false,
};

function entry(
  kind: DescriptionCommentEntry["kind"],
  writer: DescriptionCommentEntry["writer"],
  at: number,
): DescriptionCommentEntry {
  return { id: `${kind}-${at}`, kind, writer, at };
}

const BY_READER = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by: { userId: READER, name: "Ada" } };

const BY_TEAMMATE = {
  actor: DESCRIPTION_COMMENT_ACTOR.MEMBER,
  by: { userId: "teammate", name: "Lin" },
};

const BY_DELETED_ACCOUNT = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER };

const BY_AGENT = { actor: DESCRIPTION_COMMENT_ACTOR.AGENT };

function threadWith(...entries: DescriptionCommentEntry[]): DescriptionCommentThread {
  return { ...THREAD, entries };
}

describe("threadUnread", () => {
  it("draws nothing for a thread from a service that keeps no read state", () => {
    const { readThrough: _readThrough, markedUnread: _markedUnread, ...older } = THREAD;

    expect(
      threadUnread(
        { ...older, entries: [entry(DESCRIPTION_COMMENT_ENTRY.COMMENT, BY_AGENT, 3_000)] },
        READER,
      ),
    ).toBeUndefined();
  });

  it("reads a thread the reader marked unread as unread", () => {
    expect(threadUnread({ ...THREAD, markedUnread: true }, READER)).toBe(true);
  });

  it("reads a comment past the mark from an agent, a teammate, or a deleted account as unread", () => {
    for (const writer of [BY_AGENT, BY_TEAMMATE, BY_DELETED_ACCOUNT]) {
      expect(
        threadUnread(threadWith(entry(DESCRIPTION_COMMENT_ENTRY.COMMENT, writer, 3_000)), READER),
      ).toBe(true);
    }
  });

  it("reads the reader's own comment past the mark as read", () => {
    expect(
      threadUnread(threadWith(entry(DESCRIPTION_COMMENT_ENTRY.COMMENT, BY_READER, 3_000)), READER),
    ).toBe(false);
  });

  it("reads a comment at or before the mark as read", () => {
    expect(
      threadUnread(
        threadWith(
          entry(DESCRIPTION_COMMENT_ENTRY.COMMENT, BY_AGENT, READ_THROUGH),
          entry(DESCRIPTION_COMMENT_ENTRY.COMMENT, BY_TEAMMATE, 1_500),
        ),
        READER,
      ),
    ).toBe(false);
  });

  it("reads a resolve, a reopen, or an ask past the mark as read", () => {
    expect(
      threadUnread(
        threadWith(
          entry(DESCRIPTION_COMMENT_ENTRY.RESOLVED, BY_TEAMMATE, 3_000),
          entry(DESCRIPTION_COMMENT_ENTRY.REOPENED, BY_TEAMMATE, 3_100),
          entry(DESCRIPTION_COMMENT_ENTRY.ASKED, BY_AGENT, 3_200),
        ),
        READER,
      ),
    ).toBe(false);
  });
});

describe("unreadOpenThreads", () => {
  const unreadOpen = threadWith(entry(DESCRIPTION_COMMENT_ENTRY.COMMENT, BY_AGENT, 3_000));

  it("counts only the open threads that read unread", () => {
    expect(
      unreadOpenThreads(
        [
          unreadOpen,
          { ...unreadOpen, id: "resolved", status: DESCRIPTION_COMMENT_STATUS.RESOLVED },
          { ...THREAD, id: "read" },
        ],
        READER,
      ),
    ).toBe(1);
  });

  it("counts nothing from a service that keeps no read state", () => {
    const { readThrough: _readThrough, markedUnread: _markedUnread, ...older } = unreadOpen;

    expect(unreadOpenThreads([older], READER)).toBeUndefined();
  });
});

describe("threadLookSends", () => {
  const reply = entry(DESCRIPTION_COMMENT_ENTRY.COMMENT, BY_TEAMMATE, 3_000);

  it("sends a seen mark for a teammate's reply the host's optimistic mark already passed", () => {
    expect(
      threadLookSends({ ...threadWith(reply), readThrough: 9_000 }, READER, READ_MARK.SEEN),
    ).toBe(true);
  });

  it("sends no seen mark for the reader's own reply, nor any mark for a read thread", () => {
    const own = threadWith(entry(DESCRIPTION_COMMENT_ENTRY.COMMENT, BY_READER, 3_000));

    expect(threadLookSends(own, READER, READ_MARK.SEEN)).toBe(false);
    expect(
      threadLookSends({ ...threadWith(reply), readThrough: 9_000 }, READER, READ_MARK.READ),
    ).toBe(false);
  });

  it("sends nothing to a service that keeps no read state", () => {
    const { readThrough: _readThrough, markedUnread: _markedUnread, ...older } = threadWith(reply);

    expect(threadLookSends(older, READER, READ_MARK.SEEN)).toBe(false);
  });
});

describe("commentRecipients", () => {
  it("names the shower first, then agents in the thread, then agents mentioned, each once", () => {
    const [shower, asked, mentioned] = [
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      "33333333-3333-4333-8333-333333333333",
    ] as const;

    const thread = {
      entries: [
        entry(DESCRIPTION_COMMENT_ENTRY.COMMENT, BY_READER, 1),
        {
          ...entry(DESCRIPTION_COMMENT_ENTRY.ASKED, BY_READER, 2),
          asked: { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId: asked },
        },
        entry(
          DESCRIPTION_COMMENT_ENTRY.COMMENT,
          { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId: shower },
          3,
        ),
      ],
    };

    const words = [mentioned, asked]
      .map((id) => `[@Agent](https://vespin.dev/acme/agent/${id})`)
      .join(" ");

    expect(commentRecipients(shower, [{ thread, words }])).toEqual([shower, asked, mentioned]);
    expect(commentRecipients(undefined, [{ words: "No one in particular." }])).toEqual([]);
  });
});

describe("commentThreadPlace", () => {
  const nowhere = {
    anchorFrom: null,
    anchorTo: null,
    pageId: null,
    pageVersion: null,
    pageElement: null,
  };

  it("places a thread on nothing when every place column is empty", () => {
    expect(commentThreadPlace({ ...nowhere, mediaId: null })).toEqual({});
  });

  it("places a thread on its span, its page's element, and its media's region and time", () => {
    const region = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };

    expect(
      commentThreadPlace({
        anchorFrom: 3,
        anchorTo: 9,
        pageId: "page",
        pageVersion: 2,
        pageElement: "h1",
        mediaId: "shot",
        mediaRegion: region,
        mediaTimestampMs: 1_500,
      }),
    ).toEqual({
      anchor: { from: 3, to: 9 },
      page: { id: "page", version: 2, element: "h1" },
      media: { id: "shot", region, timestampMs: 1_500 },
    });
  });
});

describe("ownsCommentThread", () => {
  const onMedia = { ...THREAD, media: { id: "shot" } };

  it("gives a media subject the media's threads outside a page, whatever their task", () => {
    expect(ownsCommentThread({ mediaId: "shot" }, { ...onMedia, taskId: "task" })).toBe(true);
    expect(
      ownsCommentThread({ mediaId: "shot" }, { ...onMedia, page: { id: "page", version: 1 } }),
    ).toBe(false);
  });

  it("gives a task subject only the task's threads on no page or media", () => {
    const home = { taskId: "task" };

    expect(ownsCommentThread(home, { ...THREAD, taskId: "task" })).toBe(true);
    expect(ownsCommentThread(home, { ...THREAD, taskId: "other" })).toBe(false);
    expect(ownsCommentThread(home, { ...onMedia, taskId: "task" })).toBe(false);
  });
});
