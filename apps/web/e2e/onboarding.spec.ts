import { expect, test } from "@playwright/test";
import { openFixture } from "./fixture.js";

test("onboarding shows the workspace rail and completes new workspace creation form", async ({
  page,
}) => {
  const errors = await openFixture(page, "tasks", "tips");

  const workspacesNav = page.getByRole("navigation", { name: "Workspaces" });
  await expect(workspacesNav).toBeVisible();
  await expect(workspacesNav.getByRole("button", { name: "Ada Lovelace" })).toBeVisible();

  await workspacesNav.getByRole("button", { name: "New workspace" }).click();

  const newWorkspace = page.getByRole("region", { name: "New workspace" });
  await expect(newWorkspace).toBeVisible();
  await expect(newWorkspace.getByRole("button", { name: "Create" })).toBeDisabled();

  await newWorkspace.getByRole("textbox", { name: "Workspace name" }).fill("Acme Engineering");
  await expect(newWorkspace.getByRole("button", { name: "Create" })).toBeEnabled();

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(newWorkspace).toBeHidden();
  expect(errors).toEqual([]);
});
