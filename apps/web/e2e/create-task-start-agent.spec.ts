import { expect, test } from "@playwright/test";
import { openFixture } from "./fixture.js";

test("creating a task adds it to the workspace task list and opens it", async ({ page }) => {
  const errors = await openFixture(page, "tasks");

  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Tasks" }).click();

  await page.getByRole("button", { name: "New task in In progress" }).click();

  const titleInput = page.getByRole("textbox", { name: "New task title" });
  await expect(titleInput).toBeVisible();
  await titleInput.fill("Verify release notes");
  await titleInput.press("Enter");

  await expect(page.getByRole("main")).toContainText("Verify release notes");
  expect(errors).toEqual([]);
});
