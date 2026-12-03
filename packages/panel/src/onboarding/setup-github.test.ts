// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  GITHUB_ACCESS,
  type GitHubAccess,
  type GitHubRepository,
  type WorkspaceTokenRepository,
} from "@repo/features/github-repositories-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import {
  fakeActPort,
  fakeActPortCalls,
  fakeAppBridge,
  refusedOnPort,
} from "../testing/app-bridge.js";
import { handHostReads, holdGitHubToken, holdRepositoryLists } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { GitHubSetup } from "./setup-github.js";

/**
 * Setup's GitHub step on its two tabs: the App's repositories, each checked
 * or unchecked through the App's own act and the token's left off its list,
 * a refusal said under it. The token's paste, which refuses what no token
 * could be. And the token's repositories, checked as the host's own token
 * list says, without the workspace's listing read again, one a teammate
 * added standing disabled. Synthetic throughout.
 */

const WORKSPACE = "workspace-acme";

const INSTALL_URL = "https://github.com/apps/luke/installations/new";

const roots: (() => void)[] = [];

beforeEach(() => {
  fakeAppBridge({});
  fakeActPort({});
});

afterEach(() => {
  for (const unmount of roots.splice(0)) act(unmount);
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

/** Lets every promise settled so far run its continuations, and every notification TanStack Query queued reach what it draws. */
async function settle(): Promise<void> {
  const ticks = () =>
    act(async () => {
      for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
    });

  await ticks();
  await settleQueries(ticks);
}

/** A repository as the workspace's listing answers it, reached through `access`. */
function reached(
  fullName: string,
  updatedAt: number,
  access: GitHubAccess,
  more: Partial<GitHubRepository> = {},
): GitHubRepository {
  const [owner = "", name = ""] = fullName.split("/");

  return {
    owner,
    name,
    fullName,
    defaultBranch: "main",
    private: false,
    updatedAt,
    access,
    ...more,
  };
}

/** The step drawn in a fresh container, `onReached` hearing whether it is done. */
function drawStep(onReached: (reached: boolean) => void = () => undefined): HTMLElement {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(() => root.unmount());
  act(() =>
    root.render(withQueryClient(createElement(GitHubSetup, { workspaceId: WORKSPACE, onReached }))),
  );

  return container;
}

/** The tab named `words`. */
function tab(container: HTMLElement, words: string): HTMLElement {
  return (
    [...container.querySelectorAll<HTMLElement>('[role="radio"], [role="tab"]')].find((one) =>
      one.textContent?.startsWith(words),
    ) ?? assert.fail(`the step offers ${words}`)
  );
}

/** Each listed repository's row as a reader hears it: its words, and whether it is checked and pressable. */
function rows(container: HTMLElement): readonly string[] {
  return [...container.querySelectorAll<HTMLElement>('[role="checkbox"]')].map(
    (one) =>
      `${one.textContent} ${one.getAttribute("aria-checked") === "true" ? "checked" : "unchecked"}${
        one.hasAttribute("disabled") || one.getAttribute("aria-disabled") === "true"
          ? " disabled"
          : ""
      }`,
  );
}

/** The row of the repository named `name`. */
function row(container: HTMLElement, name: string): HTMLElement {
  return (
    [...container.querySelectorAll<HTMLElement>('[role="checkbox"]')].find((one) =>
      one.textContent?.startsWith(name),
    ) ?? assert.fail(`the list names ${name}`)
  );
}

test("the App's tab lists the repositories the App reaches, the token's left off, counts the checked ones, and checks each through the App's act, a repository's refusal standing until it is pressed again", async () => {
  let unchecked = new Set(["octo/notes"]);

  const lists = holdRepositoryLists(handHostReads({}).deliverRepositoryLists, () => ({
    repositories: {
      installed: true,
      repositories: [
        reached("octo/tools", 3, GITHUB_ACCESS.APP, { private: true }),
        reached("octo/notes", 2, GITHUB_ACCESS.APP, { checked: !unchecked.has("octo/notes") }),
        reached("acme/web", 1, GITHUB_ACCESS.TOKEN),
      ],
      installationUrl: INSTALL_URL,
    },
  }));

  const sets: unknown[] = [];
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.WORKSPACE_APP_REPOSITORY_SET]: async (payload) => {
      sets.push(payload);

      if (payload.repository === "octo/tools") throw refusedOnPort("Only admins can do this.");
      unchecked = new Set();
      await lists.again();

      return { installed: true, repositories: [], installationUrl: INSTALL_URL };
    },
  });
  const container = drawStep();

  await vi.waitFor(() =>
    assert.deepEqual(rows(container), [
      "tools\u00a0octoPrivate checked",
      "notes\u00a0octo unchecked",
    ]),
  );
  assert.equal(tab(container, "GitHub App").textContent, "GitHub App1");
  act(() => row(container, "tools").click());
  await settle();

  assert.match(container.textContent ?? "", /Only admins can do this\./u);

  act(() => row(container, "notes").click());
  await settle();

  assert.deepEqual(sets, [
    { workspaceId: WORKSPACE, repository: "octo/tools", checked: false },
    { workspaceId: WORKSPACE, repository: "octo/notes", checked: true },
  ]);
  assert.deepEqual(rows(container), ["tools\u00a0octoPrivate checked", "notes\u00a0octo checked"]);
  assert.equal(tab(container, "GitHub App").textContent, "GitHub App2");
  assert.match(
    container.textContent ?? "",
    /Only admins can do this\./u,
    "another repository's check taken leaves the refusal standing",
  );
});

test("a paste too short to be a token, entered, says GitHub's invalid words on the token's tab until it is edited, and is sent nowhere", async () => {
  holdRepositoryLists(handHostReads({}).deliverRepositoryLists, () => ({
    repositories: { installed: false, repositories: [], installationUrl: INSTALL_URL },
  }));
  holdGitHubToken(() => ({ rows: { token: null } }));
  const saved: unknown[] = [];
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.GITHUB_TOKEN_SAVE]: (payload) => {
      saved.push(payload);

      return Promise.resolve({ token: null });
    },
  });
  const container = drawStep();
  await settle();
  act(() => tab(container, "Token").click());
  await settle();

  const control = [...container.querySelectorAll("label")].find(
    (each) => each.textContent === "Paste the token",
  )?.control;

  const field = control instanceof HTMLInputElement ? control : assert.fail("no token field");

  const type = (value: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });

  type("ghp_bad");
  act(() => field.form?.requestSubmit());
  await settle();

  assert.match(container.textContent ?? "", /GitHub rejected this token\./u);
  assert.deepEqual(saved, []);

  type("ghp_bad2");
  assert.doesNotMatch(container.textContent ?? "", /GitHub rejected/u, "an edit clears the words");
});

test("the token's tab checks a repository and counts it as the host's token list lands it, the workspace's listing still offering it, and a teammate's stands checked and disabled", async () => {
  const teammates: WorkspaceTokenRepository = {
    fullName: "octo/shared",
    addedBy: "user-teammate",
    addedAt: 1,
    removable: false,
  };

  let added: WorkspaceTokenRepository[] = [teammates];
  const reads = handHostReads({ tokenRepositories: { [WORKSPACE]: { rows: added } } });

  holdRepositoryLists(reads.deliverRepositoryLists, () => ({
    repositories: {
      installed: false,
      repositories: [reached("octo/shared", 1, GITHUB_ACCESS.TOKEN)],
      addable: [
        reached("octo/tools", 3, GITHUB_ACCESS.TOKEN, { private: true }),
        reached("octo/notes", 2, GITHUB_ACCESS.TOKEN),
      ],
      installationUrl: INSTALL_URL,
    },
  }));

  holdGitHubToken(() => ({
    rows: {
      token: {
        login: "octo",
        hint: "ghp_…wxyz",
        status: GITHUB_TOKEN_STATUS.VERIFIED,
        statusAt: 1,
        addedAt: 1,
        expiresAt: null,
      },
    },
  }));
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.WORKSPACE_TOKEN_REPOSITORY_SET]: ({ repository, added: adding }) => {
      added = adding
        ? [{ fullName: repository, addedBy: "user-octo", addedAt: 2, removable: true }, ...added]
        : added.filter((one) => one.fullName !== repository);
      reads.deliverTokenRepositories({ [WORKSPACE]: { rows: added } });

      return Promise.resolve(added);
    },
  });
  const container = drawStep();
  await settle();
  // A workspace reached on a token alone opens on the token's tab.
  await vi.waitFor(() =>
    assert.deepEqual(rows(container), [
      "tools\u00a0octoPrivate unchecked",
      "notes\u00a0octo unchecked",
      "shared\u00a0octoAdded by a teammate checked disabled",
    ]),
  );

  act(() => row(container, "tools").click());
  await settle();

  assert.deepEqual(rows(container), [
    "tools\u00a0octoPrivate checked",
    "notes\u00a0octo unchecked",
    "shared\u00a0octoAdded by a teammate checked disabled",
  ]);
  assert.equal(tab(container, "Token").textContent, "Token2");

  act(() => row(container, "tools").click());
  await settle();

  assert.deepEqual(
    added.map((one) => one.fullName),
    ["octo/shared"],
  );
  assert.equal(row(container, "tools").getAttribute("aria-checked"), "false");
});

/** The member's own token, saved and verified. */
function holdVerifiedToken(): void {
  holdGitHubToken(() => ({
    rows: {
      token: {
        login: "octo",
        hint: "ghp_…wxyz",
        status: GITHUB_TOKEN_STATUS.VERIFIED,
        statusAt: 1,
        addedAt: 1,
        expiresAt: null,
      },
    },
  }));
}

/** A token repository the member added. */
function mine(fullName: string): WorkspaceTokenRepository {
  return { fullName, addedBy: "user-octo", addedAt: 2, removable: true };
}

test("a first repository checked lets setup go on only once the service takes it, though the host draws its check at once, through Back and on again", async () => {
  const reads = handHostReads({ tokenRepositories: { [WORKSPACE]: { rows: [] } } });
  holdRepositoryLists(reads.deliverRepositoryLists, () => ({
    repositories: {
      installed: false,
      repositories: [],
      addable: [reached("octo/tools", 1, GITHUB_ACCESS.TOKEN)],
      installationUrl: INSTALL_URL,
    },
  }));
  holdVerifiedToken();
  let take: () => void = () => undefined;
  fakeActPort({
    ...fakeActPortCalls(),
    // The host draws the check at once and answers once the service takes it.
    [ACT_KIND.WORKSPACE_TOKEN_REPOSITORY_SET]: ({ repository }) => {
      reads.deliverTokenRepositories({ [WORKSPACE]: { rows: [mine(repository)] } });

      return new Promise((answer) => {
        take = () => answer([mine(repository)]);
      });
    },
  });
  const heard: boolean[] = [];
  const container = drawStep((reachedNow) => heard.push(reachedNow));
  act(() => tab(container, "Token").click());
  await vi.waitFor(() => assert.deepEqual(rows(container), ["tools\u00a0octo unchecked"]));

  act(() => row(container, "tools").click());
  await settle();

  assert.deepEqual(rows(container), ["tools\u00a0octo checked"]);
  assert.equal(heard.at(-1), false, "Continue waits on the service");

  // Back and on again draws the step afresh while the check is still out.
  act(() => roots.pop()?.());
  const again: boolean[] = [];
  const container2 = drawStep((reachedNow) => again.push(reachedNow));
  // The host hands a window opened again the token repositories as they stand now.
  act(() => reads.deliverTokenRepositories({ [WORKSPACE]: { rows: [mine("octo/tools")] } }));
  await settle();

  assert.deepEqual(rows(container2), ["tools\u00a0octo checked"]);
  assert.equal(again.at(-1), false, "the step drawn again still waits on the service");

  act(() => take());
  await settle();

  assert.equal(again.at(-1), true);
});

test("unchecking the token's last repository after Back keeps the token's tab, which says the refusal as the host puts the check back", async () => {
  const reads = handHostReads({
    tokenRepositories: { [WORKSPACE]: { rows: [mine("octo/tools")] } },
  });

  holdRepositoryLists(reads.deliverRepositoryLists, () => ({
    repositories: {
      installed: false,
      repositories: [reached("octo/tools", 1, GITHUB_ACCESS.TOKEN)],
      installationUrl: INSTALL_URL,
    },
  }));
  holdVerifiedToken();
  let refuse: () => void = () => undefined;
  fakeActPort({
    ...fakeActPortCalls(),
    // The host draws the removal at once, and puts the repository back as the service refuses it.
    [ACT_KIND.WORKSPACE_TOKEN_REPOSITORY_SET]: () => {
      reads.deliverTokenRepositories({ [WORKSPACE]: { rows: [] } });

      return new Promise((_, refused) => {
        refuse = () => {
          reads.deliverTokenRepositories({ [WORKSPACE]: { rows: [mine("octo/tools")] } });
          refused(refusedOnPort("GitHub could not be reached."));
        };
      });
    },
  });
  const container = drawStep();
  await vi.waitFor(() => assert.deepEqual(rows(container), ["tools\u00a0octo checked"]));

  act(() => row(container, "tools").click());
  await settle();

  assert.equal(tab(container, "Token").getAttribute("aria-checked"), "true");
  assert.deepEqual(rows(container), ["tools\u00a0octo unchecked"]);

  act(() => refuse());
  await settle();

  assert.deepEqual(rows(container), ["tools\u00a0octo checked"]);
  assert.match(container.textContent ?? "", /GitHub could not be reached\./u);
});
