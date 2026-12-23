import { test as base, expect, type Page, type Route } from "@playwright/test";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import type { Pool } from "pg";
import {
  openDatabase,
  type SeededMember,
  type SeededWorkspace,
  seedMember,
  storedChoice,
  storedKeyLabels,
  type WorkspaceSetup,
} from "./member";

const MODEL = {
  CLAUDE: { id: "anthropic/claude-opus-5.6", name: "Opus 5.6" },
  CLAUDE_OTHER: { id: "anthropic/claude-fable-5.2", name: "Fable 5.2" },
  CODEX: { id: "openai/gpt-6.2-sol", name: "GPT-6.2 Sol" },
} as const;

const PERMISSION = {
  FULL_ACCESS: "Full access",
  ASK: "Ask for approval",
  AUTO: "Approve for me",
} as const;

const HOME: WorkspaceSetup = {
  model: MODEL.CLAUDE.id,
  permissionMode: AGENT_PERMISSION_MODE.ASK,
  keys: [{ provider: PROVIDER_KEY_PROVIDER.ANTHROPIC, label: "Harbor Claude" }],
};

const OTHER: WorkspaceSetup = {
  model: MODEL.CODEX.id,
  permissionMode: AGENT_PERMISSION_MODE.AUTO,
  keys: [
    { provider: PROVIDER_KEY_PROVIDER.OPENAI, label: "Orchard Codex" },
    { provider: PROVIDER_KEY_PROVIDER.OPENAI, label: "Orchard Spare" },
  ],
};

interface Drawn {
  readonly model: string;
  readonly permission: string;
  readonly keys: readonly string[];
}

const HOME_DRAWN: Drawn = {
  model: MODEL.CLAUDE.name,
  permission: PERMISSION.ASK,
  keys: ["Harbor Claude"],
};

const OTHER_DRAWN: Drawn = {
  model: MODEL.CODEX.name,
  permission: PERMISSION.AUTO,
  keys: ["Orchard Codex", "Orchard Spare"],
};

const test = base.extend<{ member: SeededMember }, { database: Pool }>({
  database: [
    async ({ browserName: _browserName }, use) => {
      const database = openDatabase();
      await use(database);
      await database.end();
    },
    { scope: "worker" },
  ],
  member: async ({ database, page }, use) => {
    const member = await seedMember(database, { home: HOME, other: OTHER });
    await page.goto(`/sign-in?member=${member.id}`);
    await page.waitForURL(/\/harbor-|\/orchard-/);
    await use(member);
  },
});

function agentsPage(page: Page) {
  return page.getByRole("region", { name: "Agents", exact: true });
}

async function openAgents(page: Page, workspace: SeededWorkspace): Promise<void> {
  await page.goto(`/${workspace.slug}/settings/agents`);
}

async function switchTo(page: Page, workspace: SeededWorkspace): Promise<void> {
  await page
    .getByRole("navigation", { name: "Settings pages" })
    .getByRole("button", { name: "Back", exact: true })
    .last()
    .click();
  await page
    .getByRole("navigation", { name: "Workspaces" })
    .getByRole("button", { name: new RegExp(`^${workspace.name}\\b`) })
    .click();
  await page.getByRole("button", { name: "Settings", exact: true }).first().click();
  await page
    .getByRole("navigation", { name: "Settings pages" })
    .getByRole("button", { name: "Agents", exact: true })
    .click();
  await page.waitForURL(`**/${workspace.slug}/settings/agents`);
}

async function expectDrawn(page: Page, drawn: Drawn): Promise<void> {
  const agents = agentsPage(page);
  await expect(
    agents.getByRole("button", { name: `Default permissions: ${drawn.permission}` }),
  ).toBeVisible();
  await expect(agents.getByRole("button", { name: `Model: ${drawn.model}` })).toBeVisible();
  await expect
    .poll(() =>
      agents
        .getByRole("button", { name: / actions$/ })
        .evaluateAll((each) =>
          each.map((button) => button.getAttribute("aria-label")?.replace(/ actions$/, "")),
        ),
    )
    .toEqual(drawn.keys);
  await expect(agents.getByText(/cannot run until you connect/)).toHaveCount(0);
}

function heldRequests(
  page: Page,
  matches: (url: URL, method: string) => boolean,
): Promise<{ readonly count: () => number; readonly release: () => Promise<void> }> {
  const waiting: Route[] = [];
  let held = true;

  const handler = async (route: Route) => {
    const request = route.request();

    if (held && matches(new URL(request.url()), request.method())) waiting.push(route);
    else await route.fallback();
  };

  return page.route("**/api/**", handler).then(() => ({
    count: () => waiting.length,
    release: async () => {
      held = false;
      await Promise.all(waiting.splice(0).map((route) => route.continue().catch(() => undefined)));
    },
  }));
}

async function deleteKey(page: Page, label: string): Promise<void> {
  await agentsPage(page)
    .getByRole("button", { name: `${label} actions` })
    .click();
  await page.getByRole("menuitem", { name: "Delete key" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete key" }).click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
}

test("each workspace keeps its own keys, model and permissions through reloads, switches and edits", async ({
  page,
  member,
  database,
}) => {
  await openAgents(page, member.other);
  await expectDrawn(page, OTHER_DRAWN);
  await page.reload();
  await expectDrawn(page, OTHER_DRAWN);

  await switchTo(page, member.home);
  await expectDrawn(page, HOME_DRAWN);
  await switchTo(page, member.other);
  await expectDrawn(page, OTHER_DRAWN);
  await page.reload();
  await expectDrawn(page, OTHER_DRAWN);

  await switchTo(page, member.home);
  await agentsPage(page)
    .getByRole("button", { name: /^Model: / })
    .click();
  await page.getByRole("option", { name: MODEL.CLAUDE_OTHER.name }).first().click();
  await agentsPage(page)
    .getByRole("button", { name: /^Default permissions: / })
    .click();
  await page.getByRole("option", { name: PERMISSION.FULL_ACCESS }).click();

  const edited: Drawn = {
    ...HOME_DRAWN,
    model: MODEL.CLAUDE_OTHER.name,
    permission: PERMISSION.FULL_ACCESS,
  };

  await expectDrawn(page, edited);

  await switchTo(page, member.other);
  await expectDrawn(page, OTHER_DRAWN);
  await switchTo(page, member.home);
  await expectDrawn(page, edited);
  await page.reload();
  await expectDrawn(page, edited);

  expect(await storedChoice(database, member.id, member.home)).toEqual({
    model: MODEL.CLAUDE_OTHER.id,
    permissionMode: AGENT_PERMISSION_MODE.FULL_ACCESS,
  });
  expect(await storedChoice(database, member.id, member.other)).toEqual({
    model: OTHER.model,
    permissionMode: OTHER.permissionMode,
  });
});

test("a workspace whose name arrives late still draws its own settings after a reload", async ({
  page,
  member,
}) => {
  const workspaces = await heldRequests(page, (url) => url.pathname === "/api/live/workspaces");
  await openAgents(page, member.other);
  await expect.poll(workspaces.count).toBeGreaterThan(0);
  await page.waitForTimeout(2_000);
  await workspaces.release();
  await expectDrawn(page, OTHER_DRAWN);
  await switchTo(page, member.home);
  await expectDrawn(page, HOME_DRAWN);
});

test("a workspace answering late never draws one's keys on the other", async ({ page, member }) => {
  const keysOfHome = (url: URL) =>
    url.pathname === "/api/account/provider-keys" &&
    url.searchParams.get("workspaceId") === member.home.id;

  const orchardKeys = agentsPage(page).getByRole("button", { name: /^Orchard .* actions$/ });

  const first = await heldRequests(page, keysOfHome);
  await openAgents(page, member.home);
  await expect.poll(first.count).toBeGreaterThan(0);
  await switchTo(page, member.other);
  await expect(orchardKeys).toHaveCount(2);
  await first.release();
  await page.waitForTimeout(1_000);
  await expect(orchardKeys).toHaveCount(2);

  const second = await heldRequests(page, keysOfHome);
  await switchTo(page, member.home);
  await page.waitForTimeout(1_000);
  await expect(orchardKeys).toHaveCount(0);
  await second.release();
  await expectDrawn(page, HOME_DRAWN);
  await switchTo(page, member.other);
  await expectDrawn(page, OTHER_DRAWN);
});

test("key changes still waiting when the workspace changes land in the workspace they were made in", async ({
  page,
  member,
  database,
}) => {
  await openAgents(page, member.other);
  await expect(
    agentsPage(page).getByRole("button", { name: "Orchard Spare actions" }),
  ).toBeVisible();

  const deletes = await heldRequests(
    page,
    (url, method) => method === "DELETE" && url.pathname === "/api/account/provider-keys",
  );

  await deleteKey(page, "Orchard Codex");
  await expect.poll(deletes.count).toBe(1);
  await deleteKey(page, "Orchard Spare");

  await switchTo(page, member.home);
  await expect(
    agentsPage(page).getByRole("button", { name: "Harbor Claude actions" }),
  ).toBeVisible();
  await deletes.release();

  await expect.poll(() => storedKeyLabels(database, member.id, member.other)).toEqual([]);
  expect(await storedKeyLabels(database, member.id, member.home)).toEqual(["Harbor Claude"]);
  await expect(
    agentsPage(page).getByRole("button", { name: "Harbor Claude actions" }),
  ).toBeVisible();
});
