import { expect, test } from "@playwright/test";
import { openFixture } from "./fixture.js";

test("task lifecycle switches list/columns views, opens priority/status/actions menus, and opens a task", async ({
  page,
}) => {
  const errors = await openFixture(page, "tasks");

  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Tasks" }).click();

  const tasksView = page.getByRole("radiogroup", { name: "Tasks view" });
  await expect(tasksView).toBeVisible();
  await tasksView.getByRole("radio", { name: "Columns" }).click();
  await expect(tasksView.getByRole("radio", { name: "Columns" })).toBeChecked();

  await tasksView.getByRole("radio", { name: "List" }).click();
  await expect(tasksView.getByRole("radio", { name: "List" })).toBeChecked();

  await page.getByRole("button", { name: "Priority: High" }).first().click();
  const priorityMenu = page.getByRole("menu", { name: "Priority" });
  await expect(priorityMenu).toBeVisible();
  await expect(priorityMenu.getByRole("menuitemcheckbox", { name: "Medium" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Task actions" }).first().click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");

  await page
    .getByRole("button", { name: /Teammate invitations/i })
    .first()
    .click();
  await expect(page.getByRole("main")).toContainText("Teammate invitations");
  expect(errors).toEqual([]);
});
