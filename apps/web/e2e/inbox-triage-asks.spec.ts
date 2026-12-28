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

test("pressing a decide ask's option card beside its pictures picks it, and a picture opens without picking", async ({
  page,
}) => {
  const errors = await openFixture(page, "inbox");

  await page.getByRole("button", { name: /^Inbox\b/ }).click();
  const main = page.getByRole("main");
  await main
    .getByRole("radiogroup", { name: "Inbox views" })
    .getByRole("radio", { name: "Feed" })
    .click();

  const question = main.getByText("How should a finished turn end?");
  await page.mouse.move(800, 400);
  await expect(async () => {
    if ((await question.count()) === 0) await page.mouse.wheel(0, 600);
    await expect(question).toBeVisible({ timeout: 200 });
  }).toPass();

  const doneCard = main.getByRole("checkbox", { name: /^A done card/ });
  const media = main.getByRole("list", { name: "A done card media" });
  await media.scrollIntoViewIfNeeded();

  await media.getByRole("button").first().click();
  const preview = page.getByRole("dialog", { name: /^A done card · On a desktop/ });
  await expect(preview).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await expect(doneCard).not.toBeChecked();

  const beside = await media.boundingBox();

  if (beside === null) throw new Error("the option's pictures did not draw");
  await page.mouse.click(beside.x + beside.width - 8, beside.y + beside.height / 2);
  await expect(doneCard).toBeChecked();
  expect(errors).toEqual([]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("a phone's open thread is headed by its title and place, with its actions in one menu and Back the only way out", async ({
    page,
  }) => {
    const errors = await openFixture(page, "inbox");
    await page.getByRole("button", { name: "Dismiss" }).click();
    await page.getByRole("button", { name: /^Catch up/ }).click();

    const main = page.getByRole("main");
    await main.getByRole("button", { name: "Reply in thread" }).first().dispatchEvent("click");

    await expect(
      main.getByRole("heading", { name: "Who can withdraw an invite?", level: 1 }),
    ).toBeVisible();
    await expect(
      main.locator(".thread-head").getByText("Teammate invitations", { exact: true }),
    ).toBeVisible();
    await expect(main.getByRole("button", { name: "Close thread" })).toHaveCount(0);

    await main.getByRole("button", { name: "Thread actions" }).click();
    await expect(page.getByRole("menuitem")).toHaveText([
      "Open task",
      "Copy link",
      "Resolve",
      "Later",
    ]);
    await page.keyboard.press("Escape");

    await main.getByRole("button", { name: "Inbox", exact: true }).click();
    await expect(main.getByRole("region", { name: "Inbox cards" })).toBeVisible();
    expect(errors).toEqual([]);
  });
});
