// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { CALL_FAULT } from "@repo/features";
import { FAILURE_FACT } from "@repo/features/failure-facts";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { dayText } from "@repo/features/time-format";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { installShownFailureReporter } from "../failure-report.js";
import { signedInAs } from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { ToastHost } from "../toast-host.js";
import { AccountSection } from "./account-section.js";

type SignedIn = Parameters<typeof AccountSection>[0]["account"];

const ADA_FACE = { id: "user-ada", email: "ada@example.com", name: "Ada" } as const;

const ADA: SignedIn = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  ...ADA_FACE,
  provider: ACCOUNT_PROVIDER.GITHUB,
};

afterEach(() => {
  document.body.innerHTML = "";
});

type MountSectionResult = { container: HTMLElement; root: Root };

function mountSection(onSignOut: () => Promise<void>): MountSectionResult {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      withQueryClient(
        createElement(
          Fragment,
          null,
          createElement(AccountSection, {
            account: ADA,
            onSignOut,
          }),
          createElement(ToastHost),
        ),
      ),
    ),
  );

  return { container, root };
}

const signOutButton = (within: ParentNode) =>
  [...within.querySelectorAll("button")].find(
    (candidate) => candidate.textContent === "Sign out",
  ) ?? assert.fail("a Sign out button stands");

test("Sign out signs the account out on the press, with no question first", async () => {
  let signOuts = 0;

  const { container, root } = mountSection(() => {
    signOuts += 1;

    return Promise.resolve();
  });

  await act(async () => signOutButton(container).click());

  assert.equal(signOuts, 1);
  assert.equal(document.querySelector('[role="alertdialog"], [role="dialog"]'), null);
  act(() => root.unmount());
});

const workspaceOf = (name: string, role: Workspace["role"], memberCount: number): Workspace => ({
  id: `workspace-${name}`,
  name,
  role,
  github: null,
  memberCount,
});

const deleteButton = (within: ParentNode, words = "Delete") =>
  [...within.querySelectorAll("button")].find((candidate) => candidate.textContent === words) ??
  assert.fail(`a ${words} button stands`);

test("Delete account names the workspaces the account owns and is the only member of as going with it", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() =>
    root.render(
      withQueryClient(
        createElement(AccountSection, {
          account: ADA,
          workspaces: [
            workspaceOf("Ada", WORKSPACE_ROLE.OWNER, 1),
            workspaceOf("Acme", WORKSPACE_ROLE.MEMBER, 3),
          ],
          workspacesRead: true,
          onSignOut: () => Promise.resolve(),
        }),
      ),
    ),
  );

  await act(async () => deleteButton(container).click());

  const asked = document.body.textContent ?? "";
  assert.match(asked, /Also deleted, with everything in them: Ada\./u);
  assert.doesNotMatch(asked, /Acme/u);
  act(() => root.unmount());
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

  const { container, root } = mountSection(() => Promise.resolve());
  await settleQueries();

  expect(container.textContent).toContain("Couldn't load the token.");
  expect(issues).toEqual([]);
  act(() => root.unmount());
  uninstall();
});

test("a GitHub token past its expiry says it expired", async () => {
  const expiresAt = Date.now() - 86_400_000;
  writeAppState({
    ...signedInAs(ADA_FACE),
    [LIVE_READ.GITHUB_TOKEN]: {
      [ADA_FACE.id]: {
        rows: {
          token: {
            login: "ada",
            hint: "…7f2c",
            status: GITHUB_TOKEN_STATUS.VERIFIED,
            statusAt: expiresAt,
            addedAt: expiresAt,
            expiresAt,
          },
        },
      },
    },
  });

  const { container, root } = mountSection(() => Promise.resolve());
  await settleQueries();

  expect(container.textContent).toContain(`Expired ${dayText(expiresAt)}`);
  act(() => root.unmount());
});
