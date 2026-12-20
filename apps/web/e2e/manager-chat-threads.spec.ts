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

  await page.getByRole("button", { name: "Docs manager", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Docs manager" }).first()).toBeVisible();

  await page.getByRole("button", { name: "Chief of Staff", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Chief of Staff", level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});
