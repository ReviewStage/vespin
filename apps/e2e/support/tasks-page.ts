import type { Page } from "@playwright/test";

export async function openTasksPage(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Workspace: / }).waitFor();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
}

export async function openFromTasksPage(page: Page, name: string): Promise<void> {
  await openTasksPage(page);
  await page
    .getByRole("main")
    .getByRole("button", { name: new RegExp(`^${name}\\b`) })
    .first()
    .click();
}
