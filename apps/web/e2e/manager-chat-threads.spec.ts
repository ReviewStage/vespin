import { expect, test } from "@playwright/test";
import { openFixture } from "./fixture.js";

test("manager chat submits a message and navigates between managers", async ({ page }) => {
  const errors = await openFixture(page, "inbox");

  const main = page.getByRole("main");
  const views = main.getByRole("tablist", { name: "Manager views" });
  await expect(views).toBeVisible();
  await expect(views.getByRole("tab", { name: "Messages" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  const composer = main.getByRole("textbox").first();
  await expect(composer).toBeVisible();
  await composer.fill("Checking in on the release checklist.");
  await expect(main.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
  await composer.press("Enter");
  await expect(composer).toHaveText("");

  await page.getByRole("button", { name: "Docs manager Private", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Docs manager" }).first()).toBeVisible();

  await page.getByRole("button", { name: "Chief of Staff", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Chief of Staff", level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a reply marked unread in a Manager thread stays unread until the thread is opened again", async ({
  page,
}) => {
  const errors = await openFixture(page, "inbox-device-messages");
  await page.getByRole("button", { name: "Release manager", exact: true }).click();

  const messages = page.getByRole("tabpanel", { name: "Messages" });
  const thread = page.getByRole("region", { name: "Thread" });
  const openThread = messages.getByText("3 replies", { exact: true });
  const close = page.getByRole("button", { name: "Close thread" });
  const unread = messages.getByText("Unread", { exact: true });

  await openThread.click();
  await expect(thread.getByText(/Merge #128 now/)).toBeVisible();
  await close.click();
  await expect(unread).toHaveCount(0);

  await openThread.click();
  await thread.getByText(/Merge #128 now/).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mark as unread" }).click();
  await close.click();
  await expect(unread).toBeVisible();

  await openThread.click();
  await expect(thread.getByText(/Merge #128 now/)).toBeVisible();
  await close.click();
  await expect(unread).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a Manager's setup card starts its title where an automation's card does", async ({
  page,
}) => {
  const errors = await openFixture(page, "inbox-asks");
  const main = page.getByRole("main");
  const manager = main.getByText("New Manager: Release Manager", { exact: true });
  const automation = main.getByText("New automation: Daily PR digest", { exact: true });

  await expect(manager).toBeVisible();
  await expect(automation).toBeVisible();

  const [managerBox, automationBox] = [await manager.boundingBox(), await automation.boundingBox()];

  if (managerBox === null || automationBox === null) throw new Error("a setup card did not draw");
  expect(managerBox.x).toBe(automationBox.x);
  expect(errors).toEqual([]);
});
