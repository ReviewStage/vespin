import { expect, test } from "../support/held-turn.js";
import { openFromTasksPage } from "../support/tasks-page.js";

const TASK_NAME = "Answer an ask";

const QUESTION = "Which color should the button be?";

test.use({ memberAsk: { taskName: TASK_NAME, credential: true, setupFinished: true } });

test("a member answers the agent's ask on its page and the agent's next turn takes it", async ({
  page,
  signedIn,
  heldTurn,
}) => {
  expect(signedIn.taskId).toBeDefined();

  await page.goto("/app");
  await openFromTasksPage(page, TASK_NAME);
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText(TASK_NAME);

  const start = page.getByRole("region", { name: "New agent" });
  await start
    .getByRole("textbox", { name: "Message to the agent" })
    .fill("Pick a color. [script:ask]");
  await start.getByRole("button", { name: "Send", exact: true }).click();

  const log = page.getByRole("log");

  const asking = log
    .getByRole("listitem")
    .filter({ hasText: "I need one decision before I go on." });

  await expect(asking).toContainText("Working…");
  await heldTurn.letGo();

  await expect(asking.getByText(/^Worked for /)).toBeVisible();
  await expect(asking.getByRole("group").filter({ hasText: QUESTION })).toBeVisible();

  await page
    .getByRole("list", { name: "Inbox" })
    .getByRole("button", { name: /needs you$/ })
    .click();

  const ask = page.getByRole("region", { name: QUESTION });
  await expect(ask).toContainText("The button can be blue or green.");
  await ask.getByRole("button", { name: "Green", exact: true }).click();
  await ask.getByRole("button", { name: "Send", exact: true }).click();

  await page.getByRole("button", { name: "Transcript" }).click();

  const heard = log
    .getByRole("listitem")
    .filter({ hasText: "Thanks for the answer. I will go on with it." });

  await expect(heard).toBeVisible();
  await expect(heard.getByText(/^Worked for /)).toBeVisible();
});
