// @vitest-environment jsdom

import type { InstalledSkillSummary } from "@repo/features/installed-skill-route-wire";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillInstallParams,
} from "@repo/features/installed-skill-view";
import {
  INSTALLED_SKILL_LINK,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
} from "@repo/features/installed-skill-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SettingsPageColumn } from "@repo/ui";
import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { fakeActPort, fakeActPortCalls } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { newestToastSays } from "../testing/toast.js";
import { forgetToasts } from "../toast.js";
import { ToastHost } from "../toast-host.js";
import { SkillsPage } from "./skills-page.js";

const ACME: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  memberCount: 2,
  role: WORKSPACE_ROLE.ADMIN,
  github: null,
};

const SHA = "9b3e7d1c5a2f48e60d7c1b9a8f3e2d4c6b5a7081";

const REVIEW_ID = "5d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6";

const { LIVE, MISSING } = INSTALLED_SKILL_LINK;

function linkedSkill(id: string, name: string, link: typeof LIVE | typeof MISSING) {
  return {
    id,
    scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
    name,
    description: `The ${name} skill.`,
    userInvocable: true,
    source: {
      type: INSTALLED_SKILL_SOURCE.GITHUB,
      owner: "acme",
      repo: "app",
      path: `.agents/skills/${name}`,
      ref: "main",
      sha: SHA,
      link,
    },
    enabled: true,
    workspaceId: ACME.id,
    installedBy: null,
    manageable: true,
    createdAt: 1,
    updatedAt: 1,
  } as const satisfies InstalledSkillSummary;
}

const REVIEW = linkedSkill(REVIEW_ID, "review", LIVE);

const ROLLBACK = linkedSkill("6e2f3a4b-5c6d-4e7f-9a81-92b3c4d5e6f7", "rollback", MISSING);

function found(name: string) {
  return { name, description: `The ${name} skill.`, path: `.agents/skills/${name}` };
}

const REPOSITORIES = {
  installed: true,
  repositories: ["app", "web"].map((name) => ({
    owner: "acme",
    name,
    fullName: `acme/${name}`,
    defaultBranch: "main",
    private: true,
    updatedAt: 1,
  })),
  installationUrl: "https://github.com/apps/vespin/installations/new",
};

const NOT_CONNECTED = { ...REPOSITORIES, installed: false, repositories: [] };

function mountSkills(
  acts: Parameters<typeof fakeActPort>[0] = {},
  repositories: typeof REPOSITORIES = REPOSITORIES,
): void {
  handState(
    {},
    {
      [LIVE_READ.INSTALLED_SKILLS]: { [ACME.id]: { rows: [REVIEW, ROLLBACK] } },
      [LIVE_READ.REPOSITORY_LISTS]: { [ACME.id]: { rows: repositories } },
    },
  );
  fakeActPort({
    ...fakeActPortCalls(),
    [ACT_KIND.INSTALLED_SKILLS_PREVIEW]: async (from) =>
      "repository" in from
        ? {
            repository: from.repository,
            branch: "main",
            sha: SHA,
            skills:
              from.repository === "acme/app"
                ? [found("deploy"), found("lint"), found("review")]
                : [],
          }
        : { failure: INSTALLED_SKILL_CALL_FAILURE.UNANSWERED },
    ...acts,
  });
  const root = createRoot(document.body.appendChild(document.createElement("div")));

  const page = createElement(SkillsPage, {
    control: {
      workspaces: [ACME],
      workspaceId: ACME.id,
      onLeft: () => undefined,
      listFailed: false,
      onRetryList: () => undefined,
    },
    readerId: "user-dana",
  });

  act(() =>
    root.render(
      withQueryClient(
        createElement(
          Fragment,
          null,
          createElement(SettingsPageColumn, { title: "Skills", children: page }),
          createElement(ToastHost),
        ),
      ),
    ),
  );
  onTestFinished(() => {
    act(() => root.unmount());
    forgetToasts();
    document.body.replaceChildren();
  });
}

const PRESSED =
  "button, label, [role='tab'], [role='option'], [role='menuitem'], [role='checkbox']";

function control(words: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(PRESSED)].find((each) =>
    (each.getAttribute("aria-label") ?? each.textContent ?? "").includes(words),
  );
}

async function press(words: string): Promise<void> {
  const pressed = await vi.waitFor(() => {
    const drawn = control(words);

    if (drawn === undefined) throw new Error(`Nothing to press says ${words}.`);

    return drawn;
  });

  await act(async () => pressed.click());
}

async function openRepository(name: string): Promise<void> {
  await press("New skill");
  await press("Link from GitHub repo");
  await press(name);
}

const page = () => document.body.textContent ?? "";

test("a linked skill shows its repository, branch and short commit, and is unlinked rather than edited", async () => {
  const removed = vi.fn(async ({ skillId }: { readonly skillId: string }) => ({ id: skillId }));
  mountSkills({ [ACT_KIND.INSTALLED_SKILLS_REMOVE]: removed });

  await vi.waitFor(() => expect(page()).toContain("Linked to acme/app · main · 9b3e7d1"));
  expect(document.querySelector("[data-state='attention']")?.textContent).toBe(
    "Missing from acme/app · main · 9b3e7d1",
  );

  await press("review");
  await vi.waitFor(() => expect(control("Unlink")).toBeDefined());
  expect(control("Edit")).toBeUndefined();
  await press("Unlink");
  await press("Unlink skill");

  expect(removed.mock.calls[0]?.[0]).toEqual({ skillId: REVIEW_ID });
});

test("skills picked in a repository are linked by their paths, and one already added can't be picked", async () => {
  const linked = vi.fn(async (_asked: InstalledSkillInstallParams) => ({ skills: [] }));
  mountSkills({ [ACT_KIND.INSTALLED_SKILLS_INSTALL]: linked });

  await openRepository("app");
  await vi.waitFor(() => expect(page()).toContain("Already added"));
  await press("Select all");
  await press("Link 2 skills");

  expect(linked.mock.calls[0]?.[0]).toEqual({
    workspaceId: ACME.id,
    scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
    repository: "acme/app",
    skills: [
      { name: "deploy", path: ".agents/skills/deploy" },
      { name: "lint", path: ".agents/skills/lint" },
    ],
  });
});

test("going back to the repositories drops the picks, so nothing can be linked", async () => {
  mountSkills();
  await openRepository("app");
  await press("lint");
  await vi.waitFor(() => expect(control("Link skill")?.matches(":disabled")).toBe(false));
  await press("Repository: acme/app");

  await vi.waitFor(() => expect(control("Link skill")?.matches(":disabled")).toBe(true));
});

test("a link refused for a taken name says which skill and that nothing was linked", async () => {
  mountSkills({
    [ACT_KIND.INSTALLED_SKILLS_INSTALL]: async () => ({
      failure: INSTALLED_SKILL_CALL_FAILURE.NAME_TAKEN,
      skillName: "lint",
    }),
  });

  await openRepository("app");
  await press("lint");
  await press("Link skill");

  await vi.waitFor(() =>
    expect(newestToastSays()).toContain("lint is already added there, so nothing was linked."),
  );
});

test("a repository with no skills says where they were looked for", async () => {
  mountSkills();
  await openRepository("web");

  await vi.waitFor(() =>
    expect(page()).toContain("No skills found in acme/web's .agents/skills or .claude/skills."),
  );
});

test("a repository GitHub can't reach says so and is asked again on Try again", async () => {
  const discover = vi.fn(async () => ({
    failure: INSTALLED_SKILL_CALL_FAILURE.REPOSITORY_NOT_REACHABLE,
  }));

  mountSkills({ [ACT_KIND.INSTALLED_SKILLS_PREVIEW]: discover });
  await openRepository("app");
  await vi.waitFor(() => expect(page()).toContain("could not be reached on GitHub"));
  await press("Try again");

  expect(discover).toHaveBeenCalledTimes(2);
});

test("a workspace with no GitHub offers to connect it in place of repositories", async () => {
  mountSkills({}, NOT_CONNECTED);
  await press("New skill");
  await press("Link from GitHub repo");

  await vi.waitFor(() => expect(control("Connect")).toBeDefined());
});
