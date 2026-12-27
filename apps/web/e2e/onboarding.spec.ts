import { expect, test } from "@playwright/test";
import { openFixture } from "./fixture.js";

test("onboarding shows the workspace rail and completes new workspace creation form", async ({
  page,
}) => {
  const errors = await openFixture(page, "tasks", "tips");

  const workspacesNav = page.getByRole("navigation", { name: "Workspaces" });
  await expect(workspacesNav).toBeVisible();
  await expect(workspacesNav.getByRole("button", { name: "Stage" })).toBeVisible();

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

test("setup's Connect GitHub step waits on an organization owner's approval, and lets the member connect again, open the token form and come back, or go on", async ({
  page,
}) => {
  const errors = await openFixture(page, "inbox", "setup-github-approval");

  await expect(page.getByText("Pending admin approval")).toBeVisible();
  await expect(page.getByRole("button", { name: "Check approval", exact: true })).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Choose another account", exact: true }),
  ).toBeEnabled();

  await page.getByRole("button", { name: "Use a personal access token instead" }).click();
  await expect(page.getByText("Paste the token")).toBeVisible();
  await expect(page.getByText("Pending admin approval")).toBeHidden();

  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByText("Paste the token")).toBeHidden();
  await expect(page.getByText("Pending admin approval")).toBeVisible();

  await page.getByRole("button", { name: "Continue for now" }).click();
  await expect(page.getByText("Pending admin approval")).toBeHidden();
  expect(errors).toEqual([]);
});
