import { expect, type Page } from "@playwright/test";

function fixturePath(profile: string, stage?: string): string {
  const params = new URLSearchParams({ fixture: profile });

  if (stage !== undefined) params.set("stage", stage);

  return `/app?${params.toString()}`;
}

export async function openFixture(page: Page, profile: string, stage?: string): Promise<string[]> {
  const errors: string[] = [];

  page.on("pageerror", (error) => {
    errors.push(error.message);
  });

  await page.goto(fixturePath(profile, stage), { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("main").or(page.getByRole("navigation")).first()).toBeVisible({
    timeout: 30_000,
  });

  return errors;
}
