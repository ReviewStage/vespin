// @vitest-environment jsdom

import { INBOX_STATUS, INBOX_WIRE_VERSION, type InboxItem } from "@repo/features/inbox-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { HeldReplyMessage } from "./held-reply.js";
import type { TaskInboxControl } from "./use-task-inbox.js";

const ITEM: InboxItem = {
  id: "a1b2c3d4-0000-4000-8000-000000000001",
  agentId: "agent-release",
  key: "0001",
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "Alerts wired",
  needsReply: false,
  status: INBOX_STATUS.OPEN,
  postedAt: 1_000,
  updatedAt: 1_000,
};

const PICTURE = { name: "shot.png", mediaType: "image/png", data: "iVBORw0KGgo=" } as const;

const roots: Root[] = [];

let leave: () => void = () => undefined;

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  leave();
  document.body.replaceChildren();
});

test("Copy on a reply that was not sent puts its picture on the clipboard with its words", async () => {
  const copied: string[] = [];

  leave = fakeAppPlatform({
    ...QUIET_PANEL,
    copyRich: ({ html }) => {
      copied.push(html);

      return Promise.resolve();
    },
  });

  const remedies: Pick<
    TaskInboxControl,
    "onRetryUndelivered" | "onEditUndelivered" | "onDropUndelivered"
  > = {
    onRetryUndelivered: () => undefined,
    onEditUndelivered: () => undefined,
    onDropUndelivered: () => undefined,
  };

  // SAFETY: drawing a held reply and its menu reads only the inbox's three remedies.
  const inbox = remedies as TaskInboxControl;

  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(HeldReplyMessage, {
          held: {
            sending: false,
            reply: {
              key: "key-reply",
              taskId: null,
              itemId: ITEM.id,
              text: "Ship it",
              attachments: [PICTURE],
              files: 1,
              at: 5_000,
              why: "Could not connect. Check your internet connection.",
            },
          },
          item: ITEM,
          inbox,
          author: { userId: "user-dana", name: "Dana" },
        }),
      ),
    ),
  );

  act(() => {
    host
      .querySelector(".ui-message-not-sent")
      ?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });

  const copy = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
    (each) => each.querySelector(".ui-menu-item-label")?.textContent === "Copy",
  );

  await act(async () => copy?.click());

  expect(copied).toHaveLength(1);
  expect(copied[0]).toContain("Ship it");
  expect(copied[0]).toContain(`data:${PICTURE.mediaType};base64,${PICTURE.data}`);
});
