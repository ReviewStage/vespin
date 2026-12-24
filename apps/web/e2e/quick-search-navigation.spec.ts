import { expect, test } from "@playwright/test";
import { openFixture } from "./fixture.js";

test("quick search opens the command palette, finds a seeded task, and switches workspaces", async ({
  page,
}) => {
  const errors = await openFixture(page, "tasks");

  const searchTrigger = page.getByRole("button", { name: /^Search / });
  await expect(searchTrigger).toBeVisible();
  await searchTrigger.click();

  const searchInput = page.getByRole("combobox").or(page.getByRole("searchbox")).first();
  await expect(searchInput).toBeVisible();
  await searchInput.fill("Teammate invitations");

  const match = page.getByRole("option", { name: /Teammate invitations/i }).first();
  await expect(match).toBeVisible();
  await match.click();

  await expect(page.getByRole("main")).toContainText("Teammate invitations");

  const workspaceSwitcher = page.getByRole("button", {
    name: "Dean Stratakos, 1 member",
    exact: true,
  });

  await expect(workspaceSwitcher).toBeVisible();
  await workspaceSwitcher.click();

  await expect(
    page.getByRole("button", { name: "Workspace: Dean Stratakos, 1 member" }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
