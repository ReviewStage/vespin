import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { App } from "../src/App";
import "../src/styles.css";

test("tablet visitors can reach Docs in the header and hear workflow changes", async () => {
  await page.viewport(680, 900);
  const host = document.createElement("div");
  host.dataset.uiProfile = "web";
  host.dataset.uiTheme = "light";
  document.body.append(host);
  const root = createRoot(host);

  try {
    root.render(createElement(App));
    const site = page.getByRole("navigation", { name: "Site" });
    await expect.element(site.getByRole("link", { name: "Docs" })).toBeVisible();
    await page.getByRole("button", { name: "Build" }).click();
    await expect.element(page.getByRole("status")).toHaveTextContent("Give each area an owner.");
  } finally {
    root.unmount();
    host.remove();
  }
});
