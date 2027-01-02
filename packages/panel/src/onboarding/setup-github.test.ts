// @vitest-environment jsdom

import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import {
  GITHUB_ACCESS,
  type GitHubAccess,
  type GitHubRepositoriesAnswer,
  type WorkspaceTokenRepository,
} from "@repo/features/github-repositories-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { AuthStepFoot } from "@repo/ui";
import { act, createElement, Fragment, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import type { ActVariables } from "../act.js";
import { type LeaveAsk, PlaceLeaveProvider } from "../places/place-leave.js";
import { WorkspaceConnectionGroup } from "../settings/workspace-integrations.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { type } from "../testing/automations-page.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { AppInstall, GitHubSetup, useGitHubReached } from "./setup-github.js";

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

function SetupStep({ onward }: { onward: () => void }) {
  const github = useGitHubReached();

  return createElement(
    Fragment,
    null,
    createElement(GitHubSetup, { workspaceId: WORKSPACE_ID, onReached: github.onReached }),
    createElement(AuthStepFoot, {
      at: 1,
      total: 1,
      next: github.ready
        ? { label: "Continue", onPress: () => github.saveThen(onward) }
        : undefined,
    }),
  );
}

function mountSetup(
  listing: Partial<GitHubRepositoriesAnswer>,
  onward: () => void = () => undefined,
): void {
  mountDrawn(listing, createElement(SetupStep, { onward }));
}

function mountDrawn(
  listing: Partial<GitHubRepositoriesAnswer> | undefined,
  drawn: ReactElement,
  onToken: readonly WorkspaceTokenRepository[] = [],
  tokensFailed = false,
): void {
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
        [WORKSPACE_ID]:
          listing === undefined
            ? { failed: true }
            : {
                rows: {
                  installed: false,
                  repositories: [],
                  installationUrl: "https://github.com/apps/vespin-agent/installations/new",
                  ...listing,
                },
              },
      },
      [LIVE_READ.TOKEN_REPOSITORIES]: {
        [WORKSPACE_ID]: tokensFailed ? { failed: true } : { rows: onToken },
      },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() => root.render(withQueryClient(drawn)));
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

type SavedSelection =
  | ActVariables<typeof ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET>
  | ActVariables<typeof ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET>;

function recordSaves(refuseFirst = false): readonly SavedSelection[] {
  const sent: SavedSelection[] = [];
  let refusing = refuseFirst;

  const record = (payload: SavedSelection) => {
    sent.push(payload);

    if (!refusing) return;
    refusing = false;
    throw new Error("GitHub did not answer.");
  };

  fakeActPort({
    [ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET]: async (payload) => {
      record(payload);

      return { installed: true, repositories: [], installationUrl: "https://github.com" };
    },
    [ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET]: async (payload) => {
      record(payload);

      return [];
    },
    [ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_RETRY]: async () => undefined,
  });

  return sent;
}

async function press(role: string, words: string): Promise<void> {
  const found = await vi.waitFor(() => pressable(role, words));
  await act(async () => found.click());
}

async function pressButton(words: string): Promise<void> {
  const found = [...document.body.querySelectorAll("button")].find(
    (one) => one.textContent === words,
  );

  if (found === undefined) throw new Error(`No button says ${words}.`);
  await act(async () => found.click());
}

function boxOf(words: string): string | null {
  return pressable("checkbox", words).getAttribute("aria-checked");
}

const RELAY = repository("acme/relay", GITHUB_ACCESS.APP, 3);

const LEDGER = repository("acme/ledger", GITHUB_ACCESS.APP, 2);

test("checking the App's repositories one by one or all at once sends nothing, and Continue sends one write with every check and uncheck", async () => {
  const sent = recordSaves();
  const onward = vi.fn();
  const atlas = repository("acme/atlas", GITHUB_ACCESS.APP, 1);

  mountSetup({ installed: true, repositories: [RELAY], unchecked: [LEDGER, atlas] }, onward);
  await vi.waitFor(() => expect(boxOf("Select all")).toBe("mixed"));

  await press("checkbox", "Select all");
  expect(boxOf("Select all")).toBe("true");
  await press("checkbox", "Select all");
  expect(boxOf("Select all")).toBe("false");
  await press("checkbox", "ledger");
  await press("checkbox", "atlas");
  expect(sent).toEqual([]);

  await pressButton("Continue");
  await vi.waitFor(() => expect(onward).toHaveBeenCalledOnce());
  expect(sent).toEqual([
    {
      workspaceId: WORKSPACE_ID,
      repositories: ["acme/ledger", "acme/atlas"],
      checked: true,
      alsoUnchecked: ["acme/relay"],
    },
  ]);
});

test("the token's repositories save the same way, but none the App has checked is offered", async () => {
  const sent = recordSaves();
  const onward = vi.fn();

  mountSetup(
    {
      installed: true,
      repositories: [repository("acme/secret", GITHUB_ACCESS.APP, 9)],
      addable: [
        repository("ada/notes", GITHUB_ACCESS.TOKEN, 3),
        repository("ada/site", GITHUB_ACCESS.TOKEN, 2),
      ],
    },
    onward,
  );
  await openTokenTab();
  await press("checkbox", "Select all");
  expect(sent).toEqual([]);

  await pressButton("Continue");
  await vi.waitFor(() => expect(onward).toHaveBeenCalledOnce());
  expect(sent).toEqual([
    { workspaceId: WORKSPACE_ID, repositories: ["ada/notes", "ada/site"], added: true },
  ]);
});

test("a refused save stays on the step with the selection kept, and Continue sends it again", async () => {
  const sent = recordSaves(true);
  const onward = vi.fn();

  mountSetup({ installed: true, repositories: [], unchecked: [RELAY] }, onward);
  await press("checkbox", "relay");
  await pressButton("Continue");
  await vi.waitFor(() => expect(document.body.textContent).toContain("Could not connect."));
  expect(onward).not.toHaveBeenCalled();
  expect(boxOf("relay")).toBe("true");

  await pressButton("Continue");
  await vi.waitFor(() => expect(onward).toHaveBeenCalledOnce());
  expect(sent).toHaveLength(2);
});

test("Continue with nothing changed goes on without a write", async () => {
  const sent = recordSaves();
  const onward = vi.fn();

  mountSetup({ installed: true, repositories: [RELAY] }, onward);
  await vi.waitFor(() => expect(boxOf("relay")).toBe("true"));
  await pressButton("Continue");
  expect(onward).toHaveBeenCalledOnce();
  expect(sent).toEqual([]);
});

test("Settings opens the checklist from Edit, Cancel drops the selection, and Save sends one write and closes", async () => {
  const sent = recordSaves();

  const workspace: Workspace = {
    id: WORKSPACE_ID,
    name: "Acme",
    role: WORKSPACE_ROLE.OWNER,
    github: { login: "acme", active: true },
    githubInstallations: [{ installationId: 101, login: "acme", active: true }],
  };

  mountDrawn(
    { installed: true, repositories: [RELAY], unchecked: [LEDGER] },
    createElement(WorkspaceConnectionGroup, {
      workspace,
      provider: INTEGRATION_PROVIDER.GITHUB,
    }),
  );
  await vi.waitFor(() => expect(repositoriesListed()).toEqual([["acme", ["relay"]]]));
  expect(document.body.querySelector('[role="checkbox"]')).toBeNull();

  await pressButton("Edit");
  await press("checkbox", "ledger");
  await pressButton("Cancel");
  expect(document.body.textContent).toContain("Discard changes?");
  await pressButton("Discard changes");
  await vi.waitFor(() => expect(document.body.querySelector('[role="checkbox"]')).toBeNull());
  await pressButton("Edit");
  expect(boxOf("ledger")).toBe("false");

  await pressButton("Select all");
  expect(boxOf("ledger")).toBe("true");
  await pressButton("Deselect all");
  expect(boxOf("relay")).toBe("false");
  await pressButton("Select all");
  expect(sent).toEqual([]);
  await pressButton("Save");
  await vi.waitFor(() => expect(document.body.querySelector('[role="checkbox"]')).toBeNull());
  expect(sent).toEqual([
    { workspaceId: WORKSPACE_ID, repositories: ["acme/ledger"], checked: true },
  ]);
});

function repositoriesListed() {
  return [...document.body.querySelectorAll("ul[aria-labelledby]")].map((list) => [
    document.getElementById(list.getAttribute("aria-labelledby") ?? "")?.textContent,
    [...list.querySelectorAll("li")].map((one) => one.textContent),
  ]);
}

const ON_TOKEN: WorkspaceTokenRepository = {
  fullName: "acme/ledger",
  addedBy: ACCOUNT_ID,
  addedAt: 1,
  removable: true,
};

test("a repository unchecked on the token and then checked on the App saves both changes", async () => {
  const sent = recordSaves();

  mountDrawn(
    { installed: true, repositories: [RELAY], unchecked: [LEDGER] },
    createElement(SetupStep, { onward: () => undefined }),
    [ON_TOKEN],
  );
  await openTokenTab();
  await press("checkbox", "ledger");
  await press("radio", "GitHub App");
  await press("checkbox", "ledger");
  await pressButton("Continue");
  await vi.waitFor(() =>
    expect(sent).toEqual([
      { workspaceId: WORKSPACE_ID, repositories: ["acme/ledger"], checked: true },
      { workspaceId: WORKSPACE_ID, repositories: ["acme/ledger"], added: false },
    ]),
  );
});

test("a repository unchecked on the App and then on the token saves both changes", async () => {
  const sent = recordSaves();

  mountDrawn(
    { installed: true, repositories: [LEDGER] },
    createElement(SetupStep, { onward: () => undefined }),
    [ON_TOKEN],
  );
  await press("checkbox", "ledger");
  await openTokenTab();
  await press("checkbox", "ledger");
  await pressButton("Continue");
  await vi.waitFor(() =>
    expect(sent).toEqual([
      { workspaceId: WORKSPACE_ID, repositories: ["acme/ledger"], checked: false },
      { workspaceId: WORKSPACE_ID, repositories: ["acme/ledger"], added: false },
    ]),
  );
});

test("Settings lists the App's and the token's repositories once an account, searches them, and leaves removing to Edit", async () => {
  const sent = recordSaves();

  const workspace: Workspace = {
    id: WORKSPACE_ID,
    name: "Acme",
    role: WORKSPACE_ROLE.MEMBER,
    github: { login: "acme", active: true },
    githubInstallations: [
      { installationId: 101, login: "acme", active: true },
      { installationId: 102, login: "empty", active: true },
    ],
  };

  mountDrawn(
    { installed: true, repositories: [{ ...RELAY, private: true }] },
    createElement(WorkspaceConnectionGroup, { workspace, provider: INTEGRATION_PROVIDER.GITHUB }),
    [ON_TOKEN, { ...ON_TOKEN, fullName: "Birch/site", removable: false }],
  );
  await vi.waitFor(() =>
    expect(repositoriesListed()).toEqual([
      ["acme", ["ledger", "relay"]],
      ["Birch", ["site"]],
    ]),
  );
  expect(document.body.textContent).toContain("emptyNo repositories");
  expect(document.body.textContent).not.toContain("Token");
  expect(document.body.querySelector('[aria-label="Private"]')).toBeNull();
  expect(document.body.querySelector('button[aria-haspopup="menu"]')).toBeNull();

  const search = document.body.querySelector<HTMLInputElement>(
    'input[aria-label="Search repositories"]',
  );

  if (search === null) throw new Error("No search field.");
  type(search, "birch");
  expect(repositoriesListed()).toEqual([["Birch", ["site"]]]);
  type(search, "nothing");
  expect(document.body.textContent).toContain("No repositories match");
  type(search, "");

  await pressButton("Edit");
  expect(pressable("checkbox", "relay").hasAttribute("disabled")).toBe(true);
  expect(pressable("checkbox", "relay").querySelector('[aria-label="Private"]')).not.toBeNull();
  expect(pressable("checkbox", "site").querySelector('[aria-label="Private"]')).toBeNull();
  expect(pressable("checkbox", "site").textContent).toContain("Added by a teammate");
  expect(document.body.textContent).not.toContain("Select all");
  await press("checkbox", "ledger");
  await pressButton("Save");
  await vi.waitFor(() =>
    expect(sent).toEqual([
      { workspaceId: WORKSPACE_ID, repositories: ["acme/ledger"], added: false },
    ]),
  );
});

test("Settings still lists and removes a token repository while GitHub's list cannot be read", async () => {
  const sent = recordSaves();

  const workspace: Workspace = {
    id: WORKSPACE_ID,
    name: "Acme",
    role: WORKSPACE_ROLE.OWNER,
    github: { login: "empty", active: true },
    githubInstallations: [{ installationId: 102, login: "empty", active: true }],
  };

  mountDrawn(
    undefined,
    createElement(WorkspaceConnectionGroup, { workspace, provider: INTEGRATION_PROVIDER.GITHUB }),
    [ON_TOKEN],
  );
  await vi.waitFor(() => expect(repositoriesListed()).toEqual([["acme", ["ledger"]]]));
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain("emptyCouldn't load repositories"),
  );

  await pressButton("Edit");
  await press("checkbox", "ledger");
  await pressButton("Save");
  await vi.waitFor(() =>
    expect(sent).toEqual([
      { workspaceId: WORKSPACE_ID, repositories: ["acme/ledger"], added: false },
    ]),
  );
});

const OWNED: Workspace = {
  id: WORKSPACE_ID,
  name: "Acme",
  role: WORKSPACE_ROLE.OWNER,
  github: { login: "acme", active: true },
  githubInstallations: [{ installationId: 101, login: "acme", active: true }],
};

const OWNED_SETTINGS = createElement(WorkspaceConnectionGroup, {
  workspace: OWNED,
  provider: INTEGRATION_PROVIDER.GITHUB,
});

test("a save refused after the token's part keeps the App's change, and Save sends only that again", async () => {
  const sent: SavedSelection[] = [];

  fakeActPort({
    [ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET]: async (payload) => {
      sent.push(payload);

      return [];
    },
    [ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET]: async (payload) => {
      sent.push(payload);

      if (sent.length === 2) throw new Error("GitHub did not answer.");

      return { installed: true, repositories: [], installationUrl: "https://github.com" };
    },
  });

  mountDrawn(
    {
      installed: true,
      repositories: [RELAY],
      unchecked: [LEDGER],
      addable: [repository("ada/notes", GITHUB_ACCESS.TOKEN, 3)],
    },
    OWNED_SETTINGS,
  );
  await vi.waitFor(() => expect(repositoriesListed()).toEqual([["acme", ["relay"]]]));
  await pressButton("Edit");
  await press("checkbox", "notes");
  await press("checkbox", "ledger");
  await pressButton("Save");
  await vi.waitFor(() => expect(document.body.textContent).toContain("Could not connect."));
  expect(boxOf("ledger")).toBe("true");

  await pressButton("Save");
  await vi.waitFor(() => expect(document.body.querySelector('[role="checkbox"]')).toBeNull());

  const app = { workspaceId: WORKSPACE_ID, repositories: ["acme/ledger"], checked: true };
  expect(sent).toEqual([
    { workspaceId: WORKSPACE_ID, repositories: ["ada/notes"], added: true },
    app,
    app,
  ]);
});

test("leaving Settings with unsaved repository changes asks first, even while they save", async () => {
  fakeActPort({
    [ACT_KIND.WORKSPACE_APP_REPOSITORIES_SET]: () => new Promise(() => undefined),
    [ACT_KIND.WORKSPACE_TOKEN_REPOSITORIES_SET]: () => new Promise(() => undefined),
  });
  let standing: LeaveAsk | undefined;

  const placeLeave = {
    stand: (ask: LeaveAsk) => {
      standing = ask;

      return () => {
        standing = undefined;
      };
    },
    pass: () => undefined,
    arrive: () => undefined,
    free: () => standing === undefined,
    stays: () => undefined,
    stayed: () => false,
    along: () => undefined,
  };

  mountDrawn(
    { installed: true, repositories: [RELAY] },
    createElement(PlaceLeaveProvider, { value: placeLeave }, OWNED_SETTINGS),
  );
  await vi.waitFor(() => expect(repositoriesListed()).toEqual([["acme", ["relay"]]]));
  await pressButton("Edit");
  expect(standing).toBeUndefined();
  await press("checkbox", "relay");
  await pressButton("Save");
  const leave = vi.fn();
  await act(async () => standing?.(leave, () => undefined));
  expect(document.body.textContent).toContain("Leave with unsaved changes?");
  expect(leave).not.toHaveBeenCalled();
  await pressButton("Leave");
  expect(leave).toHaveBeenCalledOnce();
});

test("Settings offers no Edit while the token's repositories cannot be read, and says so with a retry", async () => {
  mountDrawn({ installed: true, repositories: [RELAY] }, OWNED_SETTINGS, [], true);
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain("Couldn't load the token repositories"),
  );

  const words = [...document.body.querySelectorAll("button")].map((one) => one.textContent);
  expect(words).toContain("Try again");
  expect(words).not.toContain("Edit");
});

test("setup opens on the token's tab where a token is held and the App is not installed", async () => {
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

test("GitHub settings move an account here once confirmed, and stop offering it once connected", async () => {
  const sent: unknown[] = [];
  const answer = Promise.withResolvers<void>();

  fakeActPort({
    [ACT_KIND.WORKSPACE_GITHUB_MOVE]: (payload) => {
      sent.push(payload);

      return answer.promise;
    },
  });

  const press = (words: string) =>
    act(async () =>
      [...document.querySelectorAll("button")]
        .find((button) => button.textContent === words)
        ?.click(),
    );

  const source = {
    id: "personal",
    name: "Personal",
    role: WORKSPACE_ROLE.OWNER,
    github: { login: "ada", active: true },
  };

  const target = { id: WORKSPACE_ID, name: "Acme", role: WORKSPACE_ROLE.OWNER, github: null };

  const settings = (workspace: Workspace) =>
    createElement(WorkspaceConnectionGroup, { workspace, provider: INTEGRATION_PROVIDER.GITHUB });

  const root = mountWorkspaces([source, target], settings(target));
  await vi.waitFor(() =>
    expect(document.querySelector('button[aria-haspopup="menu"]')?.textContent).toBe("Connect"),
  );
  await press("Connect");
  await vi.waitFor(() =>
    expect(
      [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
    ).toEqual(["Move ada hereFrom Personal", "Connect another account"]),
  );
  await act(async () => document.querySelector<HTMLElement>('[role="menuitem"]')?.click());
  expect(document.body.textContent).toContain("Personal workspace loses its repositories.");
  expect(sent).toEqual([]);
  await press("Move");
  await vi.waitFor(() =>
    expect(sent).toEqual([{ workspaceId: WORKSPACE_ID, sourceWorkspaceId: "personal" }]),
  );
  expect(document.body.textContent).toContain("Move ada to Acme?");
  await press("Move");
  expect(sent).toHaveLength(1);
  await act(async () => answer.resolve());
  await vi.waitFor(() => expect(document.body.textContent).not.toContain("Move ada to Acme?"));

  const connected = { ...target, github: { login: "acme-org", active: true } };
  await act(async () => root.render(withQueryClient(settings(connected))));
  expect(document.body.textContent).toContain("Manage on GitHub");
  expect(
    [...document.querySelectorAll("button")].map((button) => button.textContent),
  ).not.toContain("Connect");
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
  expect(document.body.textContent).toContain("Repositories move to Acme.");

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
