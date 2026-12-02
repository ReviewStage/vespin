// composer-wheel.e2e.ts -- the wheel over a composer that does not run over scrolls the page it stands in.

import { expect, test } from "../support/signed-in.js";

// Note that the window is 400 tall, so Home's page under the window's title bar stands 344 tall, as short as it stood beside the sidebar before the frame took that row.
test.use({ memberAsk: { setupFinished: true }, viewport: { width: 1280, height: 400 } });

/** How far the journey wheels down, past what any field one line tall could take itself. */
const WHEEL_DOWN = 600;

/**
 * The regression this catches: a composer's field that traps the wheel, so
 * a page of composers, the Inbox feed's reply boxes among them, stops
 * scrolling while the pointer stands over one. Every composer draws the one
 * field (`composer-field.tsx`), a scroll container even while its words fit,
 * and a field that contained its overscroll kept the wheel from the page
 * under it. Home's own composer is that field in a page that scrolls, once
 * the window is short, with no agent or thread to stage: the member wheels
 * over its empty box, and Home's heading above it must move up out of view.
 */
test("the wheel over an empty composer scrolls the page under it", async ({ page, signedIn }) => {
  expect(signedIn.taskId).toBeUndefined();

  await page.goto("/app");
  await expect(
    page.getByText(
      "No Managers yet. A Manager turns what you ask for into tasks and starts agents on them.",
      { exact: true },
    ),
  ).toBeAttached();

  const heading = page.getByRole("main").getByRole("heading", { level: 1 });
  const field = page.getByRole("textbox", { name: "Task prompt" });
  await field.hover();
  // Note that the heading is read after the hover, because a hover scrolls its target into view first.
  await expect(heading).toBeInViewport();
  await page.mouse.wheel(0, WHEEL_DOWN);

  await expect(heading).not.toBeInViewport();
});
