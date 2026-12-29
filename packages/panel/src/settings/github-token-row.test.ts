// @vitest-environment jsdom

import { CALL_FAULT } from "@repo/features";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { GITHUB_TOKEN_STATUS, type GitHubTokenSummary } from "@repo/features/github-token-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { dayText } from "@repo/features/time-format";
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
import { GitHubTokenRow } from "./github-token-row.js";

const ADA_FACE = { id: "user-ada", email: "ada@example.com", name: "Ada" } as const;

const VIEW = { settings: settingsView(), accountDrawn: true, capabilities: [] } as const;

function mountRow() {
  return mountRoot(withQueryClient(createElement(GitHubTokenRow, { accountId: ADA_FACE.id })));
}

test("a search for the GitHub token lands on its row on GitHub's page, where links to it lead", async () => {
  writeAppState(signedInAs(ADA_FACE));
  const found = searchSettings(settingsSearchCorpus(VIEW), "personal access token");

  const held = found?.groups.flatMap(({ page, items }) =>
    items.map(({ sub, id }) => ({ page, sub, section: id })),
  );

  expect(held).toContainEqual(GITHUB_TOKEN_LINK);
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

  const { container } = mountRow();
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

  const { container } = mountRow();
  await settleQueries();

  expect(container.textContent).toContain(`Expired ${dayText(expiresAt)}`);
});

const addButton = (container: ParentNode) =>
  [...container.querySelectorAll("button")].find(({ textContent }) => textContent === "Add");

test("the Add dialog closes for a token saved elsewhere, and stays closed once that token goes", async () => {
  const dialog = () => document.querySelector('[role="dialog"]');
  writeToken(undefined);
  const { container } = mountRow();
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
