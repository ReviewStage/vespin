import { expect, type Locator, type Page, test } from "@playwright/test";
import { openFixture } from "./fixture.js";

const SENT = {
  CHAT: "Checking in on the release checklist.",
  ASK: "Ship it, the audit log can follow.",
  INBOX: "Go ahead, preview only.",
} as const;

const PROFILES = ["inbox", "inbox-device-messages"] as const;

async function sendInChat(page: Page): Promise<void> {
  const main = page.getByRole("main");
  await page.getByRole("button", { name: "Release manager", exact: true }).click();
  const box = main.getByRole("textbox", { name: "Message to the agent" });
  await box.fill(SENT.CHAT);
  await box.press("Enter");
  await expect(box).toHaveText("");
}

async function answerAskInThread(page: Page): Promise<void> {
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Reply in thread, Needs you" }).click();
  const thread = page.getByRole("region", { name: "Thread" });
  await thread.getByRole("button", { name: "Ship without it" }).click();
  const box = thread.getByRole("textbox", { name: "Add a note" });
  await box.fill(`> Left before it ships\n${SENT.ASK}`);
  await box.press("Enter");
  await expect(thread.getByRole("textbox", { name: "Reply" })).toHaveText("");
}

async function feedCard(page: Page): Promise<Locator> {
  const main = page.getByRole("main");
  await page.getByRole("button", { name: /^Inbox\b/ }).click();
  await main
    .getByRole("radiogroup", { name: "Inbox views" })
    .getByRole("radio", { name: "Feed" })
    .click();

  const card = main
    .getByRole("article")
    .filter({ hasText: "Run the memberships migration on preview?" });

  await card.scrollIntoViewIfNeeded();

  return card;
}

async function answerInInbox(page: Page): Promise<void> {
  const card = await feedCard(page);
  await card.getByRole("button", { name: /^Approve/ }).click();
  const box = card.getByRole("textbox", { name: "Add a note" });
  await box.fill(SENT.INBOX);

  await box.press("Enter");
  await expect(card.getByText("Not sent", { exact: true })).toBeVisible();
  await expect(box).toHaveText("");
}

for (const profile of PROFILES) {
  test(`a sent message leaves no draft in any box after a reload (${profile})`, async ({
    page,
  }) => {
    const errors = await openFixture(page, profile);

    await sendInChat(page);
    await answerAskInThread(page);
    await answerInInbox(page);

    await openFixture(page, profile);
    const main = page.getByRole("main");
    await page.getByRole("button", { name: "Release manager", exact: true }).click();
    await expect(main.getByRole("textbox", { name: "Message to the agent" })).toHaveText("");
    await main.getByRole("button", { name: "Reply in thread, Needs you" }).click();
    await expect(page.getByRole("region", { name: "Thread" }).getByRole("textbox")).toHaveText("");
    const card = await feedCard(page);
    await expect(card.getByRole("textbox")).toHaveText("");
    expect(errors).toEqual([]);
  });
}

test("words typed as the page reloads are back in the box", async ({ page }) => {
  const errors = await openFixture(page, "inbox");
  const box = page.getByRole("main").getByRole("textbox", { name: "Message to the agent" });
  await page.getByRole("button", { name: "Release manager", exact: true }).click();
  await box.fill(SENT.CHAT);

  await openFixture(page, "inbox");
  await page.getByRole("button", { name: "Release manager", exact: true }).click();
  await expect(box).toHaveText(SENT.CHAT);
  expect(errors).toEqual([]);
});
