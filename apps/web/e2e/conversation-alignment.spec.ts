import { expect, type Locator, test } from "@playwright/test";
import { openFixture } from "./fixture.js";

async function sides(locator: Locator): Promise<{ left: number; right: number }> {
  const box = await locator.boundingBox();

  if (box === null) throw new Error("Nothing drawn to measure");

  return { left: Math.round(box.x), right: Math.round(box.x + box.width) };
}

test("bars share the composer's outer edge and the transcript shares its words' edge", async ({
  page,
}) => {
  const errors = await openFixture(page, "agent-transcript");
  const main = page.getByRole("main");
  const words = main.getByRole("textbox", { name: "Message to the agent" });
  await expect(words).toBeVisible();

  const composer = await sides(main.locator(".agent-composer form"));
  const prose = await sides(main.getByText("Pushed to #214."));
  const bar = await sides(main.locator(".agent-published-dock > *"));

  expect(bar).toEqual(composer);
  expect(prose.left).toBe((await sides(words.locator("p").first())).left);
  expect(errors).toEqual([]);
});
