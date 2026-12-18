import { expect, test } from "@playwright/test";
import { openFixture } from "./fixture.js";

test("agent approval surface approves a pending command ask and submits a follow-up steer", async ({
  page,
}) => {
  const errors = await openFixture(page, "agent-approval");

  const main = page.getByRole("main");
  await expect(main).toBeVisible();

  const approveButton = main.getByRole("button", { name: /Allow|Approve|Run/i }).first();
  await expect(approveButton).toBeVisible();
  await approveButton.click();

  await expect(main).toContainText("Allowed");

  const composer = main.getByRole("textbox", { name: "Message to the agent" });
  await expect(composer).toBeVisible();
  await composer.fill("Keep the diff minimal.");
  await expect(main.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
  await composer.press("Enter");
  await expect(composer).toHaveText("");
  expect(errors).toEqual([]);
});
