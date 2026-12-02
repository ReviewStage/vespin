import { expect, test } from "../support/held-turn.js";
import { openFromTasksPage } from "../support/tasks-page.js";

const TASK_NAME = "Stream a turn";

test.use({ memberAsk: { taskName: TASK_NAME, credential: true, setupFinished: true } });

test("a member starts an agent and watches its turn stream in and end", async ({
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
    .fill("Look around. [script:stream]");
  await start.getByRole("button", { name: "Send", exact: true }).click();

  const reply = page
    .getByRole("log")
    .getByRole("listitem")
    .filter({ hasText: "Reading the repository first." });

  await expect(reply).toContainText("Working…");
  await heldTurn.letGo();

  await expect(reply.getByText(/^Worked for /)).toBeVisible();
  await expect(reply.getByRole("group").filter({ hasText: "Read README.md" })).toBeVisible();
  await expect(reply).toContainText(
    "Reading the repository first. The README says where to start.",
  );
  await expect(reply).toContainText(
    "The README is short. Nothing here needs changing, so I am done.",
  );
  await expect(
    page.getByRole("tablist", { name: "Agents" }).getByRole("tab", { selected: true }),
  ).not.toHaveAccessibleName(/^Working\b/);
});
