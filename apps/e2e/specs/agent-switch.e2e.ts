import type { Page } from "@playwright/test";
import { expect, test } from "../support/signed-in.js";
import { openFromTasksPage } from "../support/tasks-page.js";

const TASK_NAME = "Switch between agents";

const LONG_TURN = {
  SHORTER: { CUE: "[script:long]", LAST_WORDS: "Step 24 of 24 is done." },
  LONGER: { CUE: "[script:longer]", LAST_WORDS: "Step 48 of 48 is done." },
} as const;

test.use({ memberAsk: { taskName: TASK_NAME, credential: true, setupFinished: true } });

function gapToEnd(page: Page): Promise<number> {
  return page.evaluate(() => {
    const log = [...document.querySelectorAll<HTMLElement>('[role="log"]')].find(
      (each) => each.clientHeight > 0,
    );

    return log === undefined
      ? Number.POSITIVE_INFINITY
      : log.scrollHeight - log.clientHeight - log.scrollTop;
  });
}

async function startAgent(page: Page, cue: string): Promise<void> {
  const start = page.getByRole("region", { name: "New agent" });
  await start
    .getByRole("textbox", { name: "Message to the agent" })
    .fill(`Walk through it. ${cue}`);
  await start.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("log").getByText(/^Worked for /)).toBeVisible();
}

function twoFrames(page: Page): Promise<void> {
  return page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
}

test("a transcript opened from another agent's tab opens on its newest line", async ({
  page,
  signedIn,
}) => {
  expect(signedIn.taskId).toBeDefined();

  await page.goto("/app");
  await openFromTasksPage(page, TASK_NAME);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(TASK_NAME);

  await startAgent(page, LONG_TURN.SHORTER.CUE);
  await page.getByRole("button", { name: "New agent", exact: true }).click();
  await startAgent(page, LONG_TURN.LONGER.CUE);

  const agentTabs = page.getByRole("tablist", { name: "Agents" }).getByRole("tab");
  await expect(agentTabs).toHaveCount(2);

  const shown = await agentTabs.evaluateAll((tabs) =>
    tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true"),
  );

  const [longer, shorter] = [agentTabs.nth(shown), agentTabs.nth(1 - shown)];

  for (let round = 0; round < 2; round += 1) {
    await shorter.click();
    await expect(page.getByRole("log").getByText(LONG_TURN.SHORTER.LAST_WORDS)).toBeVisible();
    await expect.poll(() => gapToEnd(page)).toBeLessThanOrEqual(1);

    await longer.click();
    await expect(page.getByRole("log").getByText(LONG_TURN.LONGER.LAST_WORDS)).toBeVisible();
    await twoFrames(page);
    expect(await gapToEnd(page)).toBeLessThanOrEqual(1);
  }

  const log = page.getByRole("log");
  await log.hover();
  await page.mouse.wheel(0, -400);
  const back = page.getByRole("button", { name: "Scroll to the newest line" });
  await expect(back).toBeVisible();
  await twoFrames(page);
  expect(await gapToEnd(page)).toBeGreaterThan(100);
  await back.click();
  await expect.poll(() => gapToEnd(page)).toBeLessThanOrEqual(1);

  await log.getByRole("button", { name: "Copy message" }).first().focus();
  await expect(back).toBeVisible();
  await twoFrames(page);
  expect(await gapToEnd(page)).toBeGreaterThan(100);
  await back.click();
  await expect.poll(() => gapToEnd(page)).toBeLessThanOrEqual(1);

  await log.getByText("Step 1 of 48 is done.").evaluate((line) => {
    const found = document.createRange();
    found.selectNodeContents(line);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(found);
    line.scrollIntoView({ block: "center" });
  });
  await expect(back).toBeVisible();
  await twoFrames(page);
  expect(await gapToEnd(page)).toBeGreaterThan(100);
});
