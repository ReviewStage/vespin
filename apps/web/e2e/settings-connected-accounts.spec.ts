import { expect, test } from "@playwright/test";
import { openFixture } from "./fixture.js";

test("settings navigates across account, preferences, and connected accounts", async ({ page }) => {
  const errors = await openFixture(page, "settings-account");

  const nav = page.getByRole("navigation", { name: "Settings pages" });
  await expect(nav).toBeVisible();

  const accountRegion = page.getByRole("region", { name: "Account" });
  await expect(accountRegion).toBeVisible();
  await expect(accountRegion).toContainText("dean@example.com");

  const privacySwitch = accountRegion.getByRole("switch", { name: "Share usage data" });
  const wasChecked = await privacySwitch.isChecked();
  await privacySwitch.click();
  await expect(privacySwitch).toBeChecked({ checked: !wasChecked });

  await nav.getByRole("button", { name: "Preferences" }).click();
  await expect(page.getByRole("heading", { name: "Preferences" })).toBeVisible();

  await nav.getByRole("button", { name: "Integrations" }).click();
  await expect(page.getByRole("heading", { name: "Integrations" })).toBeVisible();
  expect(errors).toEqual([]);
});
