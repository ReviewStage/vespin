// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { ToastHost } from "../toast.js";
import { AccountSection } from "./account-section.js";

/**
 * Settings › Profile names the signed-in account on the face every other
 * place draws it on: its picture where the sign-in carried one, and its
 * letter on its hue where it carried none, as the sidebar's foot and a
 * workspace's member list draw the same account. Synthetic accounts.
 */

type SignedIn = Parameters<typeof AccountSection>[0]["account"];

const ADA: SignedIn = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: "user-ada",
  email: "ada@example.com",
  name: "Ada",
  provider: ACCOUNT_PROVIDER.GITHUB,
};

afterEach(() => {
  document.body.innerHTML = "";
});

type MountSectionResult = { container: HTMLElement; root: Root };

/** The section drawn with a toast host, over a Sign out of the given answer. */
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

/** A workspace of the account's, by name, role, and member count, as the Workspace page lists it. */
const workspaceOf = (name: string, role: Workspace["role"], memberCount: number): Workspace => ({
  id: `workspace-${name}`,
  name,
  role,
  github: null,
  memberCount,
});

/** The row's Delete, or the question's Delete account where `within` is its dialog. */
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
