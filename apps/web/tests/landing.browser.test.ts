import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { App } from "../src/App";
import "../src/styles.css";

test("sign-in and download stay in reach while exploring the desktop console", async () => {
  await page.viewport(1024, 600);
  const host = document.createElement("div");
  host.dataset.uiProfile = "web";
  host.dataset.uiTheme = "dark";
  document.body.append(host);
  const root = createRoot(host);

  try {
    root.render(createElement(App));
    await page.getByRole("button", { name: "Checkout" }).click();
    const header = page.getByRole("banner");
    const signIn = header.getByRole("link", { name: "Sign in" });
    const download = header.getByRole("link", { name: "Download for Mac" });
    expect(signIn.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    await expect.element(download).toBeVisible();
    expect(download.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  } finally {
    root.unmount();
    host.remove();
  }
});
