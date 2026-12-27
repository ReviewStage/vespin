// @vitest-environment jsdom

import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { CALL_FAULT } from "@repo/features";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { GITHUB_TOKEN_STATUS, type GitHubTokenSummary } from "@repo/features/github-token-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { dayText } from "@repo/features/time-format";
import { SETTINGS_SEARCH_ANCHOR_ATTRIBUTE } from "@repo/settings/settings-anchors";
import { GITHUB_TOKEN_LINK } from "@repo/settings/settings-views";
import { settingsView } from "@repo/settings/testing";
import { mountRoot } from "@repo/ui/testing/mount";
import { act, createElement } from "react";
import { expect, test } from "vitest";
import { installShownFailureReporter } from "../failure-report.js";
import { searchSettings, settingsSearchCorpus } from "../settings-search.js";
import { signedInAs } from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { GitPage } from "./git-page.js";

const ADA_FACE = { id: "user-ada", email: "ada@example.com", name: "Ada" } as const;

const ADA = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  ...ADA_FACE,
  provider: ACCOUNT_PROVIDER.GITHUB,
} as const;

const VIEW = { settings: settingsView(), accountDrawn: true, capabilities: [] } as const;

function mountPage() {
  return mountRoot(withQueryClient(createElement(GitPage, { view: VIEW, account: ADA })));
}

test("a search for the GitHub token lands on its row in Git, where links to it lead", async () => {
  writeAppState(signedInAs(ADA_FACE));
  const found = searchSettings(settingsSearchCorpus(VIEW), "personal access token");
  const { container } = mountPage();
  await settleQueries();

  const held = found?.groups.flatMap(({ page, items }) => items.map(({ id }) => ({ page, id })));
  const { page, section } = GITHUB_TOKEN_LINK;

  expect(held).toContainEqual({ page, id: section });

  expect(
    container.querySelector(`[${SETTINGS_SEARCH_ANCHOR_ATTRIBUTE}="${section}"]`)?.textContent,
  ).toContain("GitHub personal access token");
});

test("a GitHub token read the connection dropped is logged as unanswered, not raised as an issue", async () => {
  const issues: string[] = [];

  const sentry: ShownFailureSentry = {
    captureException: (error) => {
      issues.push(error.name);

      return "";
    },
    getActiveSpan: () => undefined,
    getCurrentScope: () => ({ getPropagationContext: () => ({ traceId: "" }) }),
    logger: { warn: () => undefined, error: () => undefined },
  };

  writeAppState({
    ...signedInAs(ADA_FACE),
    [LIVE_READ.GITHUB_TOKEN]: {
      [ADA_FACE.id]: {
        failed: true,
        cause: { _tag: FAILURE_FACT.HOSTED_UNANSWERED, fault: CALL_FAULT.NETWORK },
      },
    },
  });

  const uninstall = installShownFailureReporter(
    (report) => sendShownFailure(sentry, report),
    testQueryClientNow(),
  );

  const { container } = mountPage();
  await settleQueries();

  expect(container.textContent).toContain("Couldn't load the token.");
  expect(issues).toEqual([]);
  uninstall();
});

function writeToken(expiresAt: number | undefined): void {
  const token: GitHubTokenSummary | null =
    expiresAt === undefined
      ? null
      : {
          login: "ada",
          hint: "…7f2c",
          status: GITHUB_TOKEN_STATUS.VERIFIED,
          statusAt: expiresAt,
          addedAt: expiresAt,
          expiresAt,
        };

  writeAppState({
    ...signedInAs(ADA_FACE),
    [LIVE_READ.GITHUB_TOKEN]: { [ADA_FACE.id]: { rows: { token } } },
  });
}

test("a GitHub token past its expiry says it expired", async () => {
  const expiresAt = Date.now() - 86_400_000;
  writeToken(expiresAt);

  const { container } = mountPage();
  await settleQueries();

  expect(container.textContent).toContain(`Expired ${dayText(expiresAt)}`);
});

const addButton = (container: ParentNode) =>
  [...container.querySelectorAll("button")].find(({ textContent }) => textContent === "Add");

test("the Add dialog closes for a token saved elsewhere, and stays closed once that token goes", async () => {
  const dialog = () => document.querySelector('[role="dialog"]');
  writeToken(undefined);
  const { container } = mountPage();
  await settleQueries();

  await act(async () => addButton(container)?.click());
  expect(dialog()?.textContent).toContain("Paste the token");

  await act(async () => writeToken(Date.now()));
  await settleQueries();
  expect(dialog()).toBeNull();

  await act(async () => writeToken(undefined));
  await settleQueries();
  expect(addButton(container)).toBeDefined();
  expect(dialog()).toBeNull();
});
