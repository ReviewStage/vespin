import { expect, test } from "../support/member.js";

test("the app asks a visitor with no session to sign in", async ({ page }) => {
  await page.goto("/app");

  const signIn = page.getByRole("region", { name: /^Sign in to / });
  await expect(signIn.getByRole("heading", { level: 1, name: /^Sign in to / })).toBeVisible();
  await expect(signIn.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
});
