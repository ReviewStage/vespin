import { expect, test } from "@playwright/test";
import { openFixture } from "./fixture";

test("PR and diff review switches across checks, chapters, files changed, and comments", async ({
  page,
}) => {
  const pageErrors = await openFixture(page, "agent-pull-request");

  const panel = page.getByRole("complementary", { name: "Panel" });
  await expect(panel.getByRole("heading", { name: /#214/ })).toBeVisible();
  await expect(panel.getByRole("listitem", { name: "charleslpan · Approved" })).toBeVisible();
  await expect(panel.getByRole("article", { name: "Review thread by review-bot" })).toBeVisible();

  const prTabs = panel.getByRole("tablist", { name: "Pull request" });

  const checksTab = prTabs.getByRole("tab", { name: /Checks/ });
  await checksTab.click();
  await expect(checksTab).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByRole("tabpanel", { name: /Checks/ })).toBeVisible();

  const chaptersTab = prTabs.getByRole("tab", { name: /Chapters/ });
  await chaptersTab.click();
  await expect(chaptersTab).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByRole("tabpanel", { name: /Chapters/ })).toBeVisible();

  const filesTab = prTabs.getByRole("tab", { name: /Files changed/ });
  await filesTab.click();
  await expect(filesTab).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByRole("tabpanel", { name: /Files changed/ })).toBeVisible();

  const conversationTab = prTabs.getByRole("tab", { name: /Conversation/ });
  await conversationTab.click();
  await expect(conversationTab).toHaveAttribute("aria-selected", "true");

  const commentBox = panel.getByRole("textbox", { name: "Comment" });
  await commentBox.click();
  await commentBox.pressSequentially("Checked the expiry path and diff chapters.");
  const submitButton = panel.getByRole("button", { name: "Comment", exact: true });
  await expect(submitButton).toBeEnabled();
  await submitButton.click();

  expect(pageErrors).toEqual([]);
});
