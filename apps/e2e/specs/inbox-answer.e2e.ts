import { expect, test } from "../support/held-turn.js";
import { openFromTasksPage } from "../support/tasks-page.js";

const TASK_NAME = "Pick a color";

const ASK = {
  TITLE: "Which color should the button be?",
  HEARD: "Thanks for the answer. I will go on with it.",
} as const;

test.use({ memberAsk: { taskName: TASK_NAME, credential: true, setupFinished: true } });

test("a member answers the agent's ask from the Inbox and the agent goes on", async ({
  page,
  signedIn,
  heldTurn,
}) => {
  expect(signedIn.taskId).toBeDefined();

  await page.goto("/app");
  await openFromTasksPage(page, TASK_NAME);

  const start = page.getByRole("region", { name: "New agent" });
  await start
    .getByRole("textbox", { name: "Message to the agent" })
    .fill("Pick the button's color. [script:ask]");
  await start.getByRole("button", { name: "Send", exact: true }).click();

  const transcript = page.getByRole("log");

  const asking = transcript
    .getByRole("listitem")
    .filter({ hasText: "I need one decision before I go on." });

  await expect(asking).toContainText("Working…");
  await heldTurn.letGo();

  await expect(asking).toContainText("Worked for");

  await page
    .getByRole("complementary")
    .getByRole("button", { name: /^Inbox\b/ })
    .click();
  await page
    .getByRole("navigation", { name: /^Inbox items\b/ })
    .getByRole("button", { name: new RegExp(`${TASK_NAME}.*Which color should the button be\\?`) })
    .click();

  const item = page.getByRole("region", { name: ASK.TITLE });
  await expect(item.getByRole("heading", { level: 2 })).toHaveText(ASK.TITLE);
  await item.getByRole("button", { name: "Blue", exact: true }).click();
  await item.getByRole("button", { name: "Send", exact: true }).click();

  await item
    .getByRole("navigation", { name: "Path" })
    .getByRole("button", { name: "Opus 5.5" })
    .click();
  const heard = transcript.getByRole("listitem").filter({ hasText: ASK.HEARD });

  await expect(heard).toBeVisible();
  await expect(heard).toContainText("Worked for");
});
