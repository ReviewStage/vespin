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

test("setup's Connect GitHub step waits on an organization owner's approval, and lets the member connect again, use a token, or go on", async ({
  page,
}) => {
  const errors = await openFixture(page, "inbox", "setup-github-approval");

  await expect(page.getByText("Waiting for GitHub admin approval")).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Use a personal access token instead" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Continue for now" }).click();
  await expect(page.getByText("Waiting for GitHub admin approval")).toBeHidden();
  expect(errors).toEqual([]);
});
