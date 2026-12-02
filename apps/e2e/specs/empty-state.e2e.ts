import { expect, test } from "../support/signed-in.js";

test.use({ memberAsk: { setupFinished: true } });

test("a fresh member with no task sees the empty state", async ({ page, signedIn }) => {
  expect(signedIn.taskId).toBeUndefined();

  await page.goto("/app");

  await expect(page.getByText("No Managers yet.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Chief of Staff" })).toBeVisible();
});
