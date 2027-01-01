// @vitest-environment jsdom

import {
  INBOX_STATUS,
  INBOX_TAKE_BACK,
  INBOX_WIRE_VERSION,
  type InboxItem,
} from "@repo/features/inbox-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { newestToastAction } from "../testing/toast.js";
import { forgetToasts } from "../toast.js";
import { ToastHost } from "../toast-host.js";
import { type InboxResolver, useInboxResolver } from "./inbox-close.js";

const ITEM: InboxItem = {
  id: "11111111-1111-4111-8111-111111111111",
  agentId: "22222222-2222-4222-8222-222222222222",
  key: "digest-sender",
  revision: 1,
  version: INBOX_WIRE_VERSION,
  title: "Digest sender",
  needsReply: true,
  status: INBOX_STATUS.OPEN,
  postedAt: 1,
  updatedAt: 2,
};

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  forgetToasts();
  document.body.innerHTML = "";
});

test("Undo reopens for every press that resolved the item while its close was out", async () => {
  const landed = Promise.withResolvers<void>();
  let closes = 0;

  fakeActPort({
    [ACT_KIND.AGENTS_INBOX_CLOSE]: async () => {
      closes += 1;
      await landed.promise;

      return { item: { ...ITEM, status: INBOX_STATUS.CLOSED }, taken: true };
    },
    [ACT_KIND.AGENTS_INBOX_TAKE_BACK]: async () => ({
      item: ITEM,
      outcome: INBOX_TAKE_BACK.TAKEN,
    }),
  });

  let resolve: InboxResolver | undefined;

  function Holder(): null {
    resolve = useInboxResolver();

    return null;
  }

  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root?.render(
      withQueryClient(
        createElement(Fragment, null, createElement(Holder), createElement(ToastHost)),
      ),
    ),
  );

  const reopened: string[] = [];

  await act(async () => {
    resolve?.([ITEM], undefined, () => reopened.push("first"));
    resolve?.([ITEM], undefined, () => reopened.push("second"));
    landed.resolve();
    await landed.promise;
  });

  expect(closes).toBe(1);
  expect(reopened).toEqual([]);

  await act(async () => newestToastAction()?.click());

  await expect.poll(() => reopened).toEqual(["first", "second"]);
});
