// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { mountRoot } from "@repo/ui/testing/mount";
import { act, type ComponentProps, createElement, Fragment } from "react";
import { test } from "vitest";
import { withQueryClient } from "../testing/copy-feedback.js";
import { ToastHost } from "../toast-host.js";
import { AccountSection } from "./account-section.js";

type SignedIn = Parameters<typeof AccountSection>[0]["account"];

const ADA_FACE = { id: "user-ada", email: "ada@example.com", name: "Ada" } as const;

const ADA: SignedIn = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  ...ADA_FACE,
  provider: ACCOUNT_PROVIDER.GITHUB,
};

function mountSection(shown: Partial<ComponentProps<typeof AccountSection>> = {}) {
  return mountRoot(
    withQueryClient(
      createElement(
        Fragment,
        null,
        createElement(AccountSection, {
          account: ADA,
          onSignOut: () => Promise.resolve(),
          ...shown,
        }),
        createElement(ToastHost),
      ),
    ),
  );
}

const buttonNamed = (within: ParentNode, words: string) =>
  [...within.querySelectorAll("button")].find((candidate) => candidate.textContent === words) ??
  assert.fail(`a ${words} button stands`);

test("Sign out signs the account out on the press, with no question first", async () => {
  let signOuts = 0;

  const { container } = mountSection({
    onSignOut: () => {
      signOuts += 1;

      return Promise.resolve();
    },
  });

  await act(async () => buttonNamed(container, "Sign out").click());

  assert.equal(signOuts, 1);
  assert.equal(document.querySelector('[role="alertdialog"], [role="dialog"]'), null);
});

const workspaceOf = (name: string, role: Workspace["role"], memberCount: number): Workspace => ({
  id: `workspace-${name}`,
  name,
  role,
  github: null,
  memberCount,
});

test("Delete account names the workspaces the account owns and is the only member of as going with it", async () => {
  const { container } = mountSection({
    workspaces: [
      workspaceOf("Ada", WORKSPACE_ROLE.OWNER, 1),
      workspaceOf("Acme", WORKSPACE_ROLE.MEMBER, 3),
    ],
    workspacesRead: true,
  });

  await act(async () => buttonNamed(container, "Delete").click());

  const asked = document.body.textContent ?? "";
  assert.match(asked, /Also deleted, with everything in them: Ada\./u);
  assert.doesNotMatch(asked, /Acme/u);
});
