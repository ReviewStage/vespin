import "../src/app/app.css";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { GitPage } from "@repo/panel/settings/git-page";
import { handState } from "@repo/panel/testing/app-state";
import { withQueryClient } from "@repo/panel/testing/copy-feedback";
import { COMMIT_AUTHOR } from "@repo/settings";
import { settingsView } from "@repo/settings/testing";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test } from "vitest";

Object.assign(document.documentElement.dataset, { uiProfile: "web", uiDensity: "compact" });

test.each([COMMIT_AUTHOR.DEVELOPER_WITH_APP, COMMIT_AUTHOR.DEVELOPER])(
  "the commit author field and its menu show every name whole with %s chosen",
  async (commitAuthor) => {
    handState({}, {});
    const card = document.body.appendChild(document.createElement("div"));
    card.style.width = "640px";
    const root = createRoot(card);

    onTestFinished(() => {
      act(() => root.unmount());
      card.remove();
    });

    act(() =>
      root.render(
        withQueryClient(
          h(GitPage, {
            view: {
              settings: settingsView({ commitAuthor }),
              accountDrawn: true,
              capabilities: [],
            },
            account: {
              status: ACCOUNT_STATUS.SIGNED_IN,
              email: "dev@example.com",
              provider: "github",
            },
          }),
        ),
      ),
    );
    await document.fonts.ready;

    const field =
      card.querySelector<HTMLElement>('[role="combobox"]') ??
      expect.fail("No commit author field.");

    act(() => field.click());

    const names = [
      ...card.querySelectorAll<HTMLElement>(
        ".ui-select__value > .ui-text, .ui-select__text > .ui-text",
      ),
    ];

    expect(names.map((name) => name.textContent)).toEqual([
      commitAuthor === COMMIT_AUTHOR.DEVELOPER ? "You" : "You, Vespin co-author",
      "You, Vespin co-author",
      "You",
    ]);
    expect(names.filter((name) => name.scrollWidth > name.clientWidth)).toEqual([]);
  },
);
