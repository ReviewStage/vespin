// @vitest-environment jsdom

import { PICTURE_STATE } from "@repo/ui/picture-read";
import { mount } from "@repo/ui/testing/mount";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { expect, test } from "vitest";
import { PictureBlock } from "./picture-block.js";
import { keepPictureRead } from "./picture-query.js";
import { QUERY_ROOT } from "./query-keys.js";
import { AttachedFileChips } from "./tasks/attached-file-chips.js";
import { InboxPicture, InboxPictures } from "./tasks/inbox-pictures.js";

function badgeIn(host: HTMLElement): HTMLButtonElement | undefined {
  return [...host.querySelectorAll("button")].find((button) =>
    button.textContent?.includes("2 open comments, unread"),
  );
}

const VIDEO = "data:video/webm;base64,GkXfow==";

test.each([
  { media: "picture", url: "data:image/png;base64,iVBORw==", comparison: undefined },
  { media: "video", url: VIDEO, comparison: undefined },
  { media: "before and after video", url: VIDEO, comparison: { beforeUrl: VIDEO } },
  { media: "sound clip", url: "data:audio/mpeg;base64,SUQz", comparison: undefined },
])("a $media counts its open comments and opens them from the count", ({ url, comparison }) => {
  const pressed: string[] = [];

  const host = mount(
    createElement(PictureBlock, {
      state: { kind: PICTURE_STATE.READY, url },
      alt: "Invite flow",
      caption: undefined,
      comparison,
      openComments: 2,
      unreadComments: true,
      onOpen: () => pressed.push("media"),
      onOpenComments: () => pressed.push("comments"),
    }),
  );

  act(() => badgeIn(host)?.click());

  expect(pressed).toEqual(["comments"]);
});

test("an attached video's chip counts its open comments as a picture's does", () => {
  const client = new QueryClient();
  client.setQueryData([QUERY_ROOT.MEDIA_COMMENT_COUNTS, "clip"], { open: 2, unread: true });

  const host = mount(
    createElement(
      QueryClientProvider,
      { client },
      createElement(AttachedFileChips, {
        files: [{ name: "invite.webm", mediaType: "video/webm", url: VIDEO, mediaId: "clip" }],
      }),
    ),
  );

  expect(badgeIn(host)).toBeDefined();
});

test("a video in an Inbox message counts its open comments", () => {
  const client = new QueryClient();
  client.setQueryData([QUERY_ROOT.MEDIA_COMMENT_COUNTS, "clip"], { open: 2, unread: true });
  keepPictureRead(client, "item", "clip", VIDEO);

  const host = mount(
    createElement(
      QueryClientProvider,
      { client },
      createElement(InboxPictures, {
        itemId: "item",
        control: { read: () => Promise.reject(new Error("The clip is already held.")) },
        children: createElement(InboxPicture, {
          attachmentId: "clip",
          alt: "Invite flow",
          caption: undefined,
        }),
      }),
    ),
  );

  expect(badgeIn(host)).toBeDefined();
});
