import { expect, test } from "@playwright/test";
import { openFixture } from "./fixture.js";

test("inbox triage selects a decide ask option, steps through cards, and switches to feed view", async ({
  page,
}) => {
  const errors = await openFixture(page, "inbox");

  await page.getByRole("button", { name: /^Inbox\b/ }).click();

  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Inbox" })).toBeVisible();

  const options = main.getByRole("radiogroup", { name: "Options" });
  await expect(options).toBeVisible();
  await options.getByRole("radio", { name: /Both/i }).click();
  await expect(options.getByRole("radio", { name: /Both/i })).toBeChecked();

  const sendButton = main.getByRole("button", { name: "Send", exact: true });
  await expect(sendButton).toBeEnabled();

  await main.getByRole("button", { name: "Skip to the next card" }).click();
  await expect(main.getByRole("button", { name: "Previous card" })).toBeEnabled();

  const inboxViews = main.getByRole("radiogroup", { name: "Inbox views" });
  await inboxViews.getByRole("radio", { name: "Feed" }).click();
  await expect(inboxViews.getByRole("radio", { name: "Feed" })).toBeChecked();
  expect(errors).toEqual([]);
});
