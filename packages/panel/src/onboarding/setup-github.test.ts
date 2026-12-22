// @vitest-environment jsdom

import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import {
  GITHUB_ACCESS,
  type GitHubAccess,
  type GitHubRepositoriesAnswer,
} from "@repo/features/github-repositories-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { GitHubSetup } from "./setup-github.js";

const WORKSPACE_ID = "workspace-acme";
const ACCOUNT_ID = "account-ada";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function repository(fullName: string, access: GitHubAccess, pushedAt: number) {
  const [owner = "", name = ""] = fullName.split("/");

  return {
    owner,
    name,
    fullName,
    defaultBranch: "main",
    private: false,
    updatedAt: pushedAt,
    pushedAt,
    access,
  };
}

function mountSetup(listing: Partial<GitHubRepositoriesAnswer>): HTMLElement {
  handState(
    {},
    {
      account: {
        status: ACCOUNT_STATUS.SIGNED_IN,
        id: ACCOUNT_ID,
        email: "ada@example.com",
        provider: "github",
      },
      [LIVE_READ.GITHUB_TOKEN]: {
        [ACCOUNT_ID]: {
          rows: {
            token: {
              login: "ada",
              hint: "…7f2c",
              status: GITHUB_TOKEN_STATUS.VERIFIED,
              statusAt: 1,
              addedAt: 1,
              expiresAt: null,
            },
          },
        },
      },
      [LIVE_READ.REPOSITORY_LISTS]: {
        [WORKSPACE_ID]: {
          rows: {
            installed: false,
            repositories: [],
            installationUrl: "https://github.com/apps/vespin-agent/installations/new",
            ...listing,
          },
        },
      },
      [LIVE_READ.TOKEN_REPOSITORIES]: { [WORKSPACE_ID]: { rows: [] } },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        createElement(GitHubSetup, { workspaceId: WORKSPACE_ID, onReached: () => undefined }),
      ),
    ),
  );

  return container;
}

function pressable(role: string, words: string): HTMLElement {
  const found = [...document.body.querySelectorAll<HTMLElement>(`[role="${role}"]`)].find(
    (one) => (one.getAttribute("aria-label") ?? one.textContent)?.includes(words) === true,
  );

  if (found === undefined) throw new Error(`No ${role} says ${words}.`);

  return found;
}

async function openTokenTab(): Promise<void> {
  const tab = await vi.waitFor(() => pressable("radio", "Personal access token"));
  await act(async () => tab.click());
}

test("a token with nothing added yet adds every repository it reaches in one write, and none the App already lists", async () => {
  const sent: unknown[] = [];

  fakeActPort({
    [ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET]: (payload) => {
      sent.push(payload);

      return Promise.resolve([]);
    },
  });

  mountSetup({
    installed: true,
    unchecked: [repository("acme/secret", GITHUB_ACCESS.APP, 9)],
    addable: [
      repository("Acme/Secret", GITHUB_ACCESS.TOKEN, 9),
      repository("ada/notes", GITHUB_ACCESS.TOKEN, 3),
      repository("ada/site", GITHUB_ACCESS.TOKEN, 2),
    ],
  });
  await openTokenTab();
  await vi.waitFor(() => expect(sent).toHaveLength(1));

  await act(async () => pressable("radio", "GitHub App").click());
  await openTokenTab();

  expect(sent).toEqual([
    { workspaceId: WORKSPACE_ID, repositories: ["ada/notes", "ada/site"], added: true },
  ]);
});

test("the box beside Search is mixed while some are checked and checks the rest, and clears them once all are", async () => {
  const sent: unknown[] = [];

  fakeActPort({
    [ACT_KIND.WORKSPACE_APP_REPOSITORY_SET]: ({ repository: named, checked }) => {
      sent.push([named, checked]);

      return Promise.reject(new Error("unread"));
    },
  });

  const relay = repository("acme/relay", GITHUB_ACCESS.APP, 3);
  const ledger = repository("acme/ledger", GITHUB_ACCESS.APP, 2);

  mountSetup({ installed: true, repositories: [relay], unchecked: [ledger] });
  const some = await vi.waitFor(() => pressable("checkbox", "Select all"));
  expect(some.getAttribute("aria-checked")).toBe("mixed");
  await act(async () => some.click());
  await vi.waitFor(() => expect(sent).toEqual([["acme/ledger", true]]));

  for (const root of roots.splice(0)) act(() => root.unmount());
  sent.length = 0;

  mountSetup({ installed: true, repositories: [relay, ledger] });

  const all = await vi.waitFor(() => {
    const box = pressable("checkbox", "Select none");
    expect(box.getAttribute("aria-checked")).toBe("true");

    return box;
  });

  await act(async () => all.click());
  await vi.waitFor(() =>
    expect(sent).toEqual([
      ["acme/relay", false],
      ["acme/ledger", false],
    ]),
  );
});

test("setup opens on the token's tab where a token is held and the App is not installed", async () => {
  fakeActPort({
    [ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET]: () => Promise.reject(new Error("unread")),
  });

  mountSetup({ addable: [repository("ada/notes", GITHUB_ACCESS.TOKEN, 3)] });
  await vi.waitFor(() => expect(document.body.textContent).toContain("notes"));

  expect(pressable("radio", "Personal access token").getAttribute("aria-checked")).toBe("true");
});

test("setup opens on the App's tab where the App is installed, even with a token held", async () => {
  mountSetup({
    installed: true,
    repositories: [repository("acme/relay", GITHUB_ACCESS.APP, 3)],
    addable: [repository("ada/notes", GITHUB_ACCESS.TOKEN, 3)],
  });
  await vi.waitFor(() => expect(document.body.textContent).toContain("relay"));

  expect(pressable("radio", "GitHub App").getAttribute("aria-checked")).toBe("true");
});
