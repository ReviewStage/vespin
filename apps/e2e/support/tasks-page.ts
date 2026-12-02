// tasks-page.ts -- a task opened from the Tasks page, where every task stands, since the sidebar lists agents and a task no agent works on stands there alone.

import type { Page } from "@playwright/test";

/**
 * Opens the sidebar's Tasks place once the workspace is read, its head
 * naming it. Note that the place opens the listed workspace's page, so a
 * press before one is listed opens nothing.
 */
export async function openTasksPage(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Workspace: / }).waitFor();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
}

/** Opens the task named `name` from the sidebar's Tasks place, as a member reaches a task no agent works on yet. */
export async function openFromTasksPage(page: Page, name: string): Promise<void> {
  await openTasksPage(page);
  await page
    .getByRole("main")
    .getByRole("button", { name: new RegExp(`^${name}\\b`) })
    .first()
    .click();
}
