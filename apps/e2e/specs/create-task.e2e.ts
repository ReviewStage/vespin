import { expect, test } from "../support/signed-in.js";
import { openTasksPage } from "../support/tasks-page.js";

test.use({ memberAsk: { setupFinished: true } });

test("a member creates a task and sees it listed and opened", async ({ page, signedIn }) => {
  expect(signedIn.taskId).toBeUndefined();

  await page.goto("/app");
  await expect(page.getByText("No Managers yet.", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "New task" }).click();
  await expect(page.getByRole("textbox", { name: "Task prompt" })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Enter");

  const listed = page.getByRole("main").getByRole("button", { name: /^Untitled\b/ });

  const heading = page.getByRole("main").getByRole("heading", { level: 1 });

  await expect(page).toHaveURL(/\/task\/[^/]+$/);
  await expect(heading).toHaveText("Untitled");
  await expect(page).toHaveURL(/\/task\/\d+$/);

  await page.goto("/app");
  await openTasksPage(page);

  await expect(listed).toHaveCount(1);
  await listed.click();
  await expect(page).toHaveURL(/\/task\/\d+$/);
  await expect(heading).toHaveText("Untitled");
});
