import { ADMIN_FIXTURE } from "@repo/panel/admin/admin-fixture";
import { accountHref } from "@repo/panel/admin/routing";
import { QueryProvider } from "@repo/panel/query-client";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { AdminDashboard } from "../src/AdminDashboard";

const PHOTO = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";

test("an account's photo opens in the viewer on the admin page", async () => {
  const { reads, viewer } = ADMIN_FIXTURE;

  const user: typeof reads.user = async (query, signal) => {
    const detail = await reads.user(query, signal);

    return { ...detail, account: { ...detail.account, image: PHOTO } };
  };

  const address = window.location.href;
  window.history.replaceState(null, "", accountHref("user-ada"));
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);

  onTestFinished(() => {
    act(() => root.unmount());
    page.remove();
    window.history.replaceState(null, "", address);
  });

  act(() =>
    root.render(
      h(QueryProvider, null, h(AdminDashboard, { fixture: { reads: { ...reads, user }, viewer } })),
    ),
  );

  const photo = await vi.waitFor(
    () => page.querySelector("main button:has(img)") ?? expect.fail("No photo is drawn."),
  );

  act(() => photo.dispatchEvent(new MouseEvent("click", { bubbles: true })));

  expect(document.querySelector(".attachment-viewer")).not.toBeNull();
});
