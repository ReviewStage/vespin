// @vitest-environment jsdom

import {
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { LINK_DESTINATION, linkOf, type ReadLink } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { COMMENT_SUBJECT, IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { mediaCommentReplyOf } from "@repo/features/transcript-lines";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { AddressesOpenHere } from "./addresses-open-here.js";
import { ChatMessageBody } from "./chat-message-body.js";
import { MediaCommentChip } from "./line-cards.js";
import { MediaCommentsProvider } from "./media-comments-context.js";
import { OpenLinkProvider } from "./use-open-link.js";

const MANAGER = "2185d442-8e33-44f1-8765-51e918ffa629";
const PICTURE = "11111111-1111-4111-8111-111111111111";
const THREAD = "22222222-2222-4222-8222-222222222222";

const COMMENT = {
  kind: LINK_DESTINATION.COMMENT,
  agentId: MANAGER,
  mediaId: PICTURE,
  threadId: THREAD,
} as const;

const REPLY: ManagerChatLiveMessage = {
  id: "00000002",
  seq: 2,
  clientKey: "key-00000002",
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: "Chief of Staff",
  text: `[a picture](${linkOf(COMMENT, "stage")})\n\nTightened the header spacing.`,
  attachments: [],
  threadRoot: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: 2_000,
  editedAt: null,
};

const BOX = { x: 0.2, y: 0.3, width: 0.5, height: 0.4 };

function threadOn(
  media: Omit<NonNullable<DescriptionCommentThread["media"]>, "id">,
  quote = "Inbox header.png",
): DescriptionCommentThread {
  return {
    id: THREAD,
    scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
    quote,
    media: { id: PICTURE, ...media },
    section: "",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [],
    createdAt: 1,
    updatedAt: 1,
    revision: 1,
  };
}

const PNG = { contentType: "image/png", base64: "iVBORw0KGgo=" } as const;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function drawReply(
  threads: readonly DescriptionCommentThread[],
  onOpenLink: (link: ReadLink) => void = () => undefined,
  { inInbox = false, drawn }: { inInbox?: boolean; drawn?: ReactElement } = {},
) {
  const readPicture = vi.fn(() => Promise.resolve(PNG));

  const body =
    drawn ??
    createElement(ChatMessageBody, {
      agentId: MANAGER,
      message: REPLY,
      children: ({ words }) => words,
    });

  fakeActPort({ ...fakeActPortCalls(), [ACT_KIND.AGENTS_PICTURE]: readPicture });
  handState(
    {},
    {
      tasks: {
        ...IDLE_TASKS_VIEW,
        workspaces: [
          {
            id: "workspace-stage",
            slug: "stage",
            name: "Stage",
            role: WORKSPACE_ROLE.OWNER,
            github: null,
          },
        ],
      },
      [LIVE_READ.DESCRIPTION_COMMENTS]: {
        [COMMENT_SUBJECT.DESCRIPTION]: {},
        [COMMENT_SUBJECT.PAGE]: {},
        [COMMENT_SUBJECT.MEDIA]: { [PICTURE]: { rows: threads } },
      },
    },
  );

  const container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);

  await act(async () =>
    root?.render(
      withQueryClient(
        createElement(
          OpenLinkProvider,
          { value: onOpenLink },
          createElement(
            LinkWorkspaceProvider,
            { value: "stage" },
            inInbox
              ? createElement(
                  MediaCommentsProvider,
                  { value: { doors: { agents: undefined, me: undefined } } },
                  createElement(AddressesOpenHere, { open: () => false, children: body }),
                )
              : body,
          ),
        ),
      ),
    ),
  );
  await settle();

  return { container, readPicture };
}

const thumbOf = (container: HTMLElement) =>
  container.querySelector<HTMLElement>(
    "[data-comment-line] [data-mention-ref] .ui-attachment-ref-thumb",
  );

const headOf = (container: HTMLElement) =>
  container.querySelector("[data-comment-line]")?.textContent;

const iconOf = (container: HTMLElement) =>
  container.querySelector("[data-comment-line] [data-mention-ref] svg");

test("a Manager's reply on a boxed comment names the picture and draws the box cropped in its chip, private to replay", async () => {
  const { container } = await drawReply([threadOn({ region: { ...BOX, width: 0.4 } })]);

  expect(headOf(container)).toContain("Replied on");
  expect(headOf(container)).toContain("Inbox header");
  expect(headOf(container)).not.toContain(".png");
  expect(headOf(container)).not.toContain("a picture");

  const thumb = thumbOf(container);
  expect(thumb?.closest(`.${REPLAY_PRIVATE}`)).not.toBeNull();
  expect(thumb?.querySelector("img")?.style.width).toBe("250%");
  expect(container.querySelectorAll("img")).toHaveLength(1);
  expect(iconOf(container)).toBeNull();
});

test.each([
  { on: "a point", media: { region: { x: 0.4, y: 0.6, width: 0, height: 0 } } },
  { on: "the whole picture", media: {} },
])("a Manager's reply on $on draws the whole picture in its chip", async ({ media }) => {
  const { container } = await drawReply([threadOn(media)]);
  const thumb = thumbOf(container);

  expect(thumb?.tagName).toBe("IMG");
  expect(thumb?.className).toContain("object-cover");
});

test("a picture without a name is called a picture, and a comment that is gone keeps the comment icon", async () => {
  const unnamed = await drawReply([threadOn({ region: BOX }, "")]);
  expect(headOf(unnamed.container)).toContain("a picture");
  expect(thumbOf(unnamed.container)).not.toBeNull();
  act(() => root?.unmount());

  const gone = await drawReply([]);
  expect(headOf(gone.container)).toContain("a picture");
  expect(thumbOf(gone.container)).toBeNull();
  expect(iconOf(gone.container)).not.toBeNull();
  expect(gone.readPicture).not.toHaveBeenCalled();
});

test("a reply on a moment of a video names it by the comment icon without reading the video", async () => {
  const { container, readPicture } = await drawReply([
    threadOn({ region: BOX, timestampMs: 12_000 }, "Walkthrough.webm"),
  ]);

  expect(headOf(container)).toContain("Walkthrough");
  expect(thumbOf(container)).toBeNull();
  expect(iconOf(container)).not.toBeNull();
  expect(readPicture).not.toHaveBeenCalled();
});

test("pressing the chip's thumbnail opens the comment", async () => {
  const opened: ReadLink[] = [];
  const { container } = await drawReply([threadOn({ region: BOX })], (link) => opened.push(link));

  act(() => thumbOf(container)?.click());

  expect(opened.map((link) => link.place)).toEqual([COMMENT]);
});

test("in the Inbox, pressing the chip opens the picture with its comment and leaves the Inbox standing", async () => {
  const opened: ReadLink[] = [];

  const { container } = await drawReply([threadOn({ region: BOX })], (link) => opened.push(link), {
    inInbox: true,
  });

  act(() => thumbOf(container)?.click());
  await settle();

  const viewer = document.querySelector(".attachment-viewer");
  expect(viewer?.closest("[role=dialog]")?.textContent).toContain("Inbox header.png");
  expect(viewer?.querySelector("h2")?.closest(`.${REPLAY_PRIVATE}`)).not.toBeNull();
  expect(viewer?.querySelector("aside[aria-label=Comments]")).not.toBeNull();
  expect(opened).toEqual([]);
});

test.each([
  { on: "a captioned picture", quote: "Inbox header.png", near: true, says: "Inbox header" },
  { on: "an uncaptioned picture", quote: "", near: true, says: "a picture" },
  { on: "a picture out of view", quote: "Inbox header.png", near: false, says: "a picture" },
])("a Mail row's chip on $on says $says", async ({ quote, near, says }) => {
  const reply = mediaCommentReplyOf(REPLY.text);

  if (reply === undefined) throw new Error("The reply names no picture comment.");

  const { container, readPicture } = await drawReply(
    [threadOn({ region: BOX }, quote)],
    () => undefined,
    { drawn: createElement(MediaCommentChip, { reply, agentId: MANAGER, near }) },
  );

  expect(container.querySelector("[data-mention-ref]")?.textContent).toContain(says);
  expect(container.querySelector(".ui-attachment-ref-thumb") !== null).toBe(near);
  expect(readPicture).toHaveBeenCalledTimes(near ? 1 : 0);
});
