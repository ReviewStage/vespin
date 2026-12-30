import "../src/app/app.css";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import { openStagedBrowserLive, STAGED_BROWSER_PAGE } from "@repo/panel/staged-browser-live";
import { CloudBrowserPane } from "@repo/panel/tasks/cloud-browser-pane";
import { fakeActPort } from "@repo/panel/testing/app-bridge";
import { fakeAppPlatform, QUIET_PANEL } from "@repo/panel/testing/app-platform";
import { handState } from "@repo/panel/testing/app-state";
import { settle, withQueryClient } from "@repo/panel/testing/copy-feedback";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";
import { page, userEvent } from "vitest/browser";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

const AGENT = "11111111-1111-4111-8111-111111111111";

const WORDS = "Put GitHub first";

const EDITED_WORDS =
  ".ui-rect-float:not([inert]) .comment-composer[data-mode=edit] [contenteditable=true]";

async function openPane(): Promise<void> {
  await page.viewport(1000, 800);
  const uninstall = fakeAppPlatform({ ...QUIET_PANEL, openBrowserLive: openStagedBrowserLive });
  fakeActPort({});
  handState({});
  const frame = document.body.appendChild(document.createElement("div"));
  Object.assign(frame.style, { display: "flex", width: "1000px", height: "800px" });
  const root = createRoot(frame);

  onTestFinished(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    uninstall();
  });
  await act(async () =>
    root.render(
      withQueryClient(
        h(CloudBrowserPane, {
          tab: {
            id: "tab-1",
            agentId: AGENT,
            address: STAGED_BROWSER_PAGE.ADDRESS,
            title: STAGED_BROWSER_PAGE.TITLE,
            openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
            driver: null,
            createdAt: 1,
            lastActedAt: 1,
          },
          owner: {
            name: "Ada",
            icon: h("span"),
            subject: {
              name: "Ada",
              tile: { kind: "app" },
              read: () => {
                throw new Error("The agent's card is never opened here.");
              },
            },
            models: undefined,
            onOpen: () => undefined,
          },
          shown: true,
          memberName: () => undefined,
        }),
      ),
    ),
  );
  await settle();
}

async function holdNote(): Promise<void> {
  await userEvent.click(page.getByRole("button", { name: "Comment on the page" }));
  await pickElement();
  await userEvent.fill(page.getByRole("textbox", { name: "Add a comment" }), WORDS);
  await userEvent.click(page.getByRole("button", { name: "Start a review" }));
}

const pickElement = () => userEvent.click(page.getByLabelText("The page", { exact: true }));

function need(selector: string): Element {
  const found = document.querySelector(selector);

  if (found === null) throw new Error(`no ${selector} drawn`);

  return found;
}

const buttonsUnderWords = () =>
  need(".comment-composer .ui-composer-foot-bar").getBoundingClientRect().top -
  need(".comment-composer [contenteditable=true]").getBoundingClientRect().bottom;

test("a comment's words have a row of their own over its buttons, empty or typed", async () => {
  await openPane();
  await holdNote();
  await pickElement();
  const field = page.getByRole("textbox", { name: "Add a comment" });
  await expect.element(field).toBeVisible();
  expect(buttonsUnderWords()).toBeGreaterThanOrEqual(0);

  await userEvent.fill(field, WORDS);
  expect(buttonsUnderWords()).toBeGreaterThanOrEqual(0);
});

test("Edit on a held note's card opens its words in the card", async () => {
  await openPane();
  await holdNote();
  await userEvent.click(need(".page-comment-pin button"));
  await userEvent.click(page.getByRole("button", { name: "Comment actions" }));
  await userEvent.click(page.getByRole("menuitem", { name: /^Edit/ }));

  await expect.poll(() => document.querySelector(EDITED_WORDS)?.textContent).toContain(WORDS);
});
