// @vitest-environment jsdom

import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import {
  GITHUB_ACCESS,
  type GitHubAccess,
  type GitHubRepositoriesAnswer,
} from "@repo/features/github-repositories-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { WorkspaceIntegrationPage } from "../settings/workspace-integrations.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { AppInstall, GitHubSetup } from "./setup-github.js";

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
    (one) => (one.closest("label") ?? one).textContent?.includes(words) === true,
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

test("the list's header box is mixed while some are checked and checks the rest, and clears them once all are", async () => {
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
    const box = pressable("checkbox", "Select all");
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

function mountInstall(workspaces: readonly Workspace[], onTokenInstead?: () => void): void {
  mountWorkspaces(
    workspaces,
    createElement(AppInstall, { workspaceId: WORKSPACE_ID, onTokenInstead }),
  );
}

function mountWorkspaces(workspaces: readonly Workspace[], page: React.ReactElement): Root {
  handState(
    {},
    {
      account: {
        status: ACCOUNT_STATUS.SIGNED_IN,
        id: ACCOUNT_ID,
        email: "ada@example.com",
        provider: "github",
      },
      tasks: { ...IDLE_TASKS_VIEW, workspaces },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(page)));

  return root;
}

test("GitHub settings stop offering moves from unrelated workspaces once connected", async () => {
  const source = {
    id: "personal",
    name: "Personal",
    role: WORKSPACE_ROLE.OWNER,
    github: { login: "ada", active: true },
  };

  const target = { id: WORKSPACE_ID, name: "Acme", role: WORKSPACE_ROLE.OWNER, github: null };

  const settings = (workspace: Workspace) =>
    createElement(WorkspaceIntegrationPage, { workspace, service: INTEGRATION_PROVIDER.GITHUB });

  const root = mountWorkspaces([source, target], settings(target));
  await vi.waitFor(() => expect(document.body.textContent).toContain("Move from Personal"));

  const connected = { ...target, github: { login: "acme-org", active: true } };
  await act(async () => root.render(withQueryClient(settings(connected))));
  expect(document.body.textContent).toContain("Manage on GitHub");
  expect(document.body.textContent).not.toContain("Move from Personal");
});

test("the account card names both workspaces and moves the connection in one click", async () => {
  let tokenOpen = false;
  const sent: unknown[] = [];

  fakeActPort({
    [ACT_KIND.WORKSPACE_GITHUB_MOVE]: (payload) => {
      sent.push(payload);

      return Promise.resolve();
    },
  });

  mountInstall(
    [
      {
        id: "workspace-personal",
        name: "Ada Lovelace",
        role: WORKSPACE_ROLE.OWNER,
        github: { login: "acme-org", active: true },
        githubInstallations: [{ installationId: 1, login: "acme-org", active: true }],
      },
      {
        id: WORKSPACE_ID,
        name: "Acme",
        role: WORKSPACE_ROLE.ADMIN,
        github: null,
        githubInstallations: [],
      },
    ],
    () => {
      tokenOpen = true;
    },
  );

  await vi.waitFor(() => expect(document.body.textContent).toContain("acme-org"));
  expect(document.body.textContent).toContain("From Ada Lovelace");
  expect(document.body.textContent).toContain("Repositories and webhooks move to Acme.");

  const buttons = [...document.body.querySelectorAll("button")];
  const moveButton = buttons.find((one) => one.textContent === "Move here");
  const tokenButton = buttons.find((one) => one.textContent === "Use a personal access token");

  expect(buttons.some((one) => one.textContent === "Connect a different account")).toBe(true);
  await act(async () => tokenButton?.click());
  expect(tokenOpen).toBe(true);
  await act(async () => moveButton?.click());
  await vi.waitFor(() =>
    expect(sent).toEqual([{ workspaceId: WORKSPACE_ID, sourceWorkspaceId: "workspace-personal" }]),
  );
});

test("omits the move button when the user does not manage the source workspace", async () => {
  mountInstall([
    {
      id: "workspace-shared",
      name: "Shared Team",
      role: WORKSPACE_ROLE.MEMBER,
      github: { login: "acme-org", active: true },
      githubInstallations: [{ installationId: 1, login: "acme-org", active: true }],
    },
    {
      id: WORKSPACE_ID,
      name: "Acme",
      role: WORKSPACE_ROLE.OWNER,
      github: null,
      githubInstallations: [],
    },
  ]);

  await vi.waitFor(() =>
    expect(document.body.textContent).toContain("acme-org is already connected to Shared Team"),
  );

  const moveButton = [...document.body.querySelectorAll("button")].find((one) =>
    one.textContent?.startsWith("Move "),
  );

  expect(moveButton).toBeUndefined();
});

test("replaces the waiting spinner with an in-card error and Try again when reopening GitHub fails", async () => {
  let attempt = 0;

  fakeActPort({
    [ACT_KIND.WORKSPACE_GITHUB_CONNECT]: () => {
      attempt += 1;

      if (attempt === 2) return Promise.reject(new Error("Could not open GitHub"));

      return Promise.resolve();
    },
  });

  mountInstall(
    [
      {
        id: WORKSPACE_ID,
        name: "Acme",
        role: WORKSPACE_ROLE.OWNER,
        github: null,
        githubInstallations: [],
      },
    ],
    () => undefined,
  );

  const installButton = [...document.body.querySelectorAll("button")].find(
    (one) => one.textContent === "Install on GitHub",
  );

  await act(async () => installButton?.click());

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain("Waiting for GitHub");
    expect(document.body.querySelector('[role="status"]')).not.toBeNull();
  });

  const openAgain = [...document.body.querySelectorAll("button")].find(
    (one) => one.textContent === "Open GitHub again",
  );

  await act(async () => openAgain?.click());

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain("Couldn't connect GitHub");
    expect(document.body.textContent).toContain("Could not connect.");
  });

  expect(document.body.textContent).not.toContain("Waiting for GitHub");
  expect(document.body.querySelector('[role="status"]')).toBeNull();

  const tryAgain = [...document.body.querySelectorAll("button")].find(
    (one) => one.textContent === "Try again",
  );

  await act(async () => tryAgain?.click());

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain("Waiting for GitHub");
    expect(document.body.querySelector('[role="status"]')).not.toBeNull();
  });
});

test("pending admin approval renders Pending admin approval with Check approval and Choose another account actions", async () => {
  const sent: unknown[] = [];

  fakeActPort({
    [ACT_KIND.WORKSPACE_GITHUB_CONNECT]: (payload) => {
      sent.push(payload);

      return Promise.resolve();
    },
  });

  mountInstall(
    [
      {
        id: WORKSPACE_ID,
        name: "Acme",
        role: WORKSPACE_ROLE.OWNER,
        github: null,
        githubInstallations: [],
        githubApprovalRequestedAt: 1_700_000_000_000,
      },
    ],
    () => undefined,
  );

  await vi.waitFor(() => expect(document.body.textContent).toContain("Pending admin approval"));
  expect(document.body.textContent).toContain("A GitHub organization owner needs to approve");

  const buttons = [...document.body.querySelectorAll("button")];
  const check = buttons.find((one) => one.textContent === "Check approval");
  const another = buttons.find((one) => one.textContent === "Choose another account");

  expect(check).toBeDefined();
  expect(another).toBeDefined();

  await act(async () => check?.click());
  await act(async () => another?.click());

  await vi.waitFor(() =>
    expect(sent).toEqual([{ workspaceId: WORKSPACE_ID }, { workspaceId: WORKSPACE_ID }]),
  );
});

test("connecting a different account after a failed move enters the waiting state without showing the stale move error", async () => {
  fakeActPort({
    [ACT_KIND.WORKSPACE_GITHUB_MOVE]: () => Promise.reject(new Error("Move failed")),
    [ACT_KIND.WORKSPACE_GITHUB_CONNECT]: () => Promise.resolve(),
  });

  mountInstall([
    {
      id: "workspace-personal",
      name: "Ada Lovelace",
      role: WORKSPACE_ROLE.OWNER,
      github: { login: "acme-org", active: true },
      githubInstallations: [{ installationId: 1, login: "acme-org", active: true }],
    },
    {
      id: WORKSPACE_ID,
      name: "Acme",
      role: WORKSPACE_ROLE.OWNER,
      github: null,
      githubInstallations: [],
    },
  ]);

  const moveButton = await vi.waitFor(() => {
    const button = [...document.body.querySelectorAll("button")].find(
      (one) => one.textContent === "Move here",
    );

    if (button === undefined) throw new Error("Move here not mounted");

    return button;
  });

  await act(async () => moveButton.click());
  await vi.waitFor(() => expect(document.body.textContent).toContain("Could not connect."));

  const connectDifferent = [...document.body.querySelectorAll("button")].find(
    (one) => one.textContent === "Connect a different account",
  );

  await act(async () => connectDifferent?.click());

  await vi.waitFor(() => {
    expect(document.body.textContent).toContain("Waiting for GitHub");
    expect(document.body.querySelector('[role="status"]')).not.toBeNull();
  });

  expect(document.body.textContent).not.toContain("Couldn't connect GitHub");
});
