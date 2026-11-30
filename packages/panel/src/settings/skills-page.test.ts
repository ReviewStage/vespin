// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  type InstalledSkillDraft,
  type InstalledSkillSummary,
  SKILL_DRAFT_KIND,
} from "@repo/features/installed-skill-route-wire";
import { INSTALLED_SKILL_CALL_FAILURE } from "@repo/features/installed-skill-view";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { SKILLS_LINE } from "@repo/features/skills-settings-words";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  type AppInstalledSkills,
  type AppStateDelivery,
  type AppWorkspaceMembers,
  NO_KEYS_HELD,
} from "@repo/host/app-state";
import type { PortActKind } from "@repo/host/contract";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { fakeActPort, fakeAppBridge, quietHold } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { restOn } from "../testing/hint-rest.js";
import { ToastHost } from "../toast.js";
import { SkillFormDialog } from "./skill-form-dialog.js";
import { SkillsPage } from "./skills-page.js";

/**
 * Settings › Skills and its Create skill form over a host answering as the
 * service would: the skills of the workspace Settings shows are held for it
 * and drawn as the host lays them, the workspace's standing before the
 * account's own, each with where it came from and who added it; a member
 * who is not an owner or admin sees View alone in a workspace skill's ⋯,
 * which reads the skill's text and files; Delete asks first; and a skill
 * made lights its row. In the form, a SKILL.md pasted into the empty
 * Instructions fills every field; a GitHub source in the box at its head
 * is drafted by Fill, several skills listed to choose one, and a draft that left scripts out
 * says so; Create waits for a name by the rule and some instructions and
 * sends the form for the group it was opened for; Edit fills the form from
 * the skill and says what saving drops; a refusal is said in words; and
 * Everyone in the workspace is offered to every member, never in a
 * personal workspace. Synthetic names and ids.
 */

const READER = "user-ada";
const SHA = "3f9c2e1aa0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5";
const SOURCE = "vercel-labs/agent-skills";

const TEXT =
  "---\nname: pr-style\ndescription: How PRs read here.\ndisable-model-invocation: true\n---\n\nLead with the change.";

function skill(
  name: string,
  scope: InstalledSkillSummary["scope"],
  extra: Partial<InstalledSkillSummary> = {},
): InstalledSkillSummary {
  return {
    id: "00000000-0000-4000-8000-000000000000",
    scope,
    name,
    description: `${name} described`,
    userInvocable: true,
    source: { type: INSTALLED_SKILL_SOURCE.TEXT },
    enabled: true,
    installedBy: READER,
    manageable: true,
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  };
}

const RELEASE_NOTES = skill("release-notes", INSTALLED_SKILL_SCOPE.WORKSPACE, {
  id: "11111111-1111-4111-8111-111111111111",
  installedBy: "user-dean",
  source: {
    type: INSTALLED_SKILL_SOURCE.GITHUB,
    owner: "acme",
    repo: "agent-skills",
    path: "skills/release-notes",
    ref: "main",
    sha: SHA,
  },
});

const PR_STYLE = skill("pr-style", INSTALLED_SKILL_SCOPE.PERSONAL, {
  id: "22222222-2222-4222-8222-222222222222",
});

/** What the service drafts of the pasted source: its skills to choose from, or the one chosen, its script left out. */
function draftOf(text: string, chosen: string | undefined): InstalledSkillDraft {
  if (text.includes("empty")) {
    return { kind: SKILL_DRAFT_KIND.CHOOSE, owner: "acme", repo: "empty", skills: [] };
  }

  if (chosen === undefined) {
    return {
      kind: SKILL_DRAFT_KIND.CHOOSE,
      owner: "vercel-labs",
      repo: "agent-skills",
      skills: [
        { name: "web-design-guidelines", description: "Review a UI.", path: "skills/web" },
        { name: "react-best-practices", path: "skills/react" },
      ],
    };
  }

  return {
    kind: SKILL_DRAFT_KIND.DRAFT,
    form: {
      name: chosen,
      description: "Review a UI.",
      modelInvocable: true,
      instructions: "# Guidelines\n\nCheck the spacing.",
    },
    leftOut: 1,
  };
}

/** The skills the test's service holds, which its host lays on the document for every workspace held. */
let stored: InstalledSkillSummary[] = [];

/** The workspaces whose skills the window holds. */
let held = new Set<string>();

/** Each held workspace's skills as the test's host lays them on the document, under the version it last delivered. */
let laid: AppInstalledSkills = NO_KEYS_HELD;
let version = 1;

/** The window's listeners to the document's deliveries. */
const listeners = new Set<(delivery: AppStateDelivery) => void>();

/** The workspace's people, which name who installed a skill. */
const MEMBERS: AppWorkspaceMembers = {
  "workspace-stage": {
    rows: {
      members: [
        {
          userId: "user-dean",
          name: "Dean",
          email: "dean@example.com",
          role: WORKSPACE_ROLE.ADMIN,
        },
      ],
    },
  },
};

/** Lays every held workspace's skills as they are stored now and delivers them, as the host does as a read moves or a write is drawn. */
function laySkills(): void {
  laid = Object.fromEntries([...held].map((workspaceId) => [workspaceId, { rows: stored }]));
  version += 1;

  for (const listener of [...listeners]) {
    listener({ version, entries: { [LIVE_READ.INSTALLED_SKILLS]: laid } });
  }
}

/** Every act the page sent, in order. */
let sent: { kind: PortActKind; payload: unknown }[] = [];

/** Whether the next write is refused, for a credential in the skill. */
let refuseWrite = false;

/** How many of the next drafts the service never answers, which the port refuses. */
let unreachedDrafts = 0;

/** The files beside the read skill's SKILL.md. */
let readFiles: { path: string; bytes: number }[] = [];

/** The read skill's instructions, which a save writes over. */
let readInstructions = "# PR style";

const roots: Root[] = [];

beforeEach(() => {
  fakeAppPlatform(QUIET_PANEL);
  stored = [RELEASE_NOTES, PR_STYLE];
  held = new Set();
  laid = NO_KEYS_HELD;
  version = 1;
  listeners.clear();
  fakeAppBridge({
    requestAppState: () =>
      Promise.resolve(
        stateWith(
          {},
          {
            version,
            [LIVE_READ.INSTALLED_SKILLS]: laid,
            [LIVE_READ.WORKSPACE_MEMBERS]: MEMBERS,
          },
        ),
      ),
    onAppState: (listener: (delivery: AppStateDelivery) => void) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  });
  sent = [];
  refuseWrite = false;
  unreachedDrafts = 0;
  readFiles = [{ path: "examples/good.md", bytes: 2_048 }];
  readInstructions = "# PR style";
  fakeActPort({
    [ACT_KIND.INSTALLED_SKILLS_FOLLOW]: (payload) => {
      sent.push({ kind: ACT_KIND.INSTALLED_SKILLS_FOLLOW, payload });
      held.add(payload.workspaceId);
      // Note that the host lays what it read once the hold is taken, never inside it.
      void Promise.resolve().then(laySkills);

      return quietHold();
    },
    [ACT_KIND.INSTALLED_SKILLS_READ]: (payload) => {
      sent.push({ kind: ACT_KIND.INSTALLED_SKILLS_READ, payload });

      return Promise.resolve({
        id: payload.skillId,
        skillFile: `---\nname: pr-style\ndescription: pr-style described\ndisable-model-invocation: true\n---\n${readInstructions}`,
        files: [{ path: "SKILL.md", bytes: 48 }, ...readFiles],
      });
    },
    [ACT_KIND.INSTALLED_SKILLS_REMOVE]: (payload) => {
      sent.push({ kind: ACT_KIND.INSTALLED_SKILLS_REMOVE, payload });
      stored = stored.filter((each) => each.id !== payload.skillId);
      laySkills();

      return Promise.resolve({ id: payload.skillId });
    },
    [ACT_KIND.INSTALLED_SKILLS_DRAFT]: (payload) => {
      sent.push({ kind: ACT_KIND.INSTALLED_SKILLS_DRAFT, payload });

      if (unreachedDrafts > 0) {
        unreachedDrafts -= 1;

        return Promise.reject(new Error("offline"));
      }

      return Promise.resolve(draftOf(payload.text, payload.skill));
    },
    [ACT_KIND.INSTALLED_SKILLS_CREATE]: (payload) => {
      sent.push({ kind: ACT_KIND.INSTALLED_SKILLS_CREATE, payload });

      if (refuseWrite) {
        return Promise.resolve({
          failure: INSTALLED_SKILL_CALL_FAILURE.CREDENTIAL,
          skillName: payload.form.name,
        });
      }

      const made = skill(payload.form.name, payload.scope, {
        id: "33333333-3333-4333-8333-333333333330",
      });

      // The host draws a skill made as it answers.
      stored = [...stored, made];
      laySkills();

      return Promise.resolve({ skill: made });
    },
    [ACT_KIND.INSTALLED_SKILLS_UPDATE]: (payload) => {
      sent.push({ kind: ACT_KIND.INSTALLED_SKILLS_UPDATE, payload });
      readInstructions = payload.form.instructions;

      return Promise.resolve({ skill: { ...PR_STYLE, name: payload.form.name } });
    },
  });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 8; tick += 1) await Promise.resolve();
  });
}

function workspace(extra: Partial<Workspace> = {}): Workspace {
  return {
    id: "workspace-stage",
    name: "Stage",
    role: WORKSPACE_ROLE.OWNER,
    github: null,
    ...extra,
  };
}

function mount(element: React.ReactElement): void {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  // Note that each mount reads the document afresh, over the bridge this test installed.
  act(() => root.render(withQueryClient(element)));
}

async function mountPage(shown = workspace()): Promise<void> {
  mount(
    createElement(
      Fragment,
      null,
      createElement(SkillsPage, {
        control: {
          workspaces: [shown],
          workspaceId: shown.id,
          onLeft: () => undefined,
          listFailed: false,
          onRetryList: () => undefined,
        },
        readerId: READER,
      }),
      createElement(ToastHost),
    ),
  );
  await settle();
  // Note that the page stands read once the skills the host holds reach their query.
  await vi.waitFor(() =>
    assert.equal(document.body.textContent?.includes("Reading your skills"), false),
  );
}

async function mountDialog(
  shown = workspace(),
  onClose: () => void = () => undefined,
): Promise<InstalledSkillSummary[]> {
  const written: InstalledSkillSummary[] = [];
  mount(
    createElement(SkillFormDialog, {
      open: true,
      workspace: shown,
      subject: { scope: INSTALLED_SKILL_SCOPE.PERSONAL },
      onWritten: (made) => written.push(made),
      onClose,
      onExited: () => undefined,
    }),
  );
  await settle();

  return written;
}

const button = (words: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent === words,
  ) ?? assert.fail(`no ${words} button`);

function typeInto(field: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;

  act(() => {
    // Note that the value goes through the element's own setter, as typing does, so React hears it.
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** The form's act at the foot's end: Create, or Save. */
const primary = () =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent === "Create" || each.textContent === "Save",
  ) ?? assert.fail("no Create or Save button");

/** A field of the form, by its label. */
const fieldOf = (label: string) =>
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].find(
    (each) => each.labels?.[0]?.querySelector(".ui-field-words")?.textContent === label,
  ) ?? assert.fail(`no ${label} field`);

/** Whether agents use the skill on their own, as its box stands. */
const automatic = () =>
  [...document.querySelectorAll<HTMLLabelElement>("label")]
    .find((each) => each.textContent === SKILLS_LINE.AUTOMATIC)
    ?.querySelector<HTMLInputElement>('input[type="checkbox"]') ??
  assert.fail("no Allow agents box");

/** Whether the form's Fill is still reading the source. */
const draftReading = () =>
  [...document.querySelectorAll("button")].some(
    (each) => each.getAttribute("aria-busy") === "true",
  );

/** Pastes `text` into the empty Instructions. */
function paste(text: string): void {
  typeInto(fieldOf(SKILLS_LINE.INSTRUCTIONS), text);
}

/** Puts `source` in the box at the form's head, presses Fill, and waits for its draft to land. */
async function fillFrom(source: string): Promise<void> {
  typeInto(fieldOf(SKILLS_LINE.SOURCE), source);
  act(() => button(SKILLS_LINE.FILL).click());
  await settle();
  await vi.waitFor(() => assert.equal(draftReading(), false));
}

/** The skills of a pasted source to choose one from. */
const choices = () =>
  document.querySelectorAll<HTMLElement>(`[aria-label="${SKILLS_LINE.CHOOSE}"] [role="radio"]`);

/** Fills the form's name and instructions by hand. */
function fill(name: string, instructions: string): void {
  typeInto(fieldOf(SKILLS_LINE.NAME), name);
  typeInto(fieldOf(SKILLS_LINE.INSTRUCTIONS), instructions);
}

/** The row a skill's name labels. */
const rowOf = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(".ui-settings-row")].find(
    (each) => each.querySelector(".ui-settings-row-label")?.textContent === name,
  ) ?? assert.fail(`no row for ${name}`);

/** The ⋯ of a skill's row, none where it draws none. */
const moreOf = (name: string) =>
  rowOf(name).querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');

/** What a skill's ⋯ offers, opened and closed again. */
function menuOf(name: string): (string | null)[] {
  const more = moreOf(name) ?? assert.fail(`no ⋯ for ${name}`);
  act(() => more.click());
  const items = [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent);
  act(() => more.click());

  return items;
}

/** Chooses `words` in a skill's ⋯, and lets what it asked settle. */
async function choose(name: string, words: string): Promise<void> {
  const more = moreOf(name) ?? assert.fail(`no ⋯ for ${name}`);
  act(() => more.click());
  act(() =>
    (
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (item) => item.textContent === words,
      ) ?? assert.fail(`no ${words} in the ⋯`)
    ).click(),
  );
  await settle();
}

/** The dialog standing over the page. */
const dialog = (role = "dialog") =>
  document.querySelector<HTMLElement>(`[role="${role}"]`) ?? assert.fail(`no ${role}`);

const sentOf = (kind: PortActKind) =>
  sent.filter((each) => each.kind === kind).map((each) => each.payload);

test("the workspace's skills stand before the account's own, each with where it came from and who added it", async () => {
  await mountPage();

  assert.deepEqual(sentOf(ACT_KIND.INSTALLED_SKILLS_FOLLOW), [{ workspaceId: "workspace-stage" }]);

  const headings = [...document.querySelectorAll("h2")].map((each) => each.textContent);
  assert.deepEqual(headings, ["Stage", "Only you"]);
  assert.equal(
    rowOf("release-notes").querySelector(".ui-settings-row-state")?.textContent,
    "acme/agent-skills @ 3f9c2e1, added by Dean",
  );
  assert.equal(
    rowOf("release-notes").querySelector(".ui-settings-row-description")?.firstChild?.textContent,
    "release-notes described",
  );
  assert.equal(
    rowOf("pr-style").querySelector(".ui-settings-row-state"),
    null,
    "a skill written in the form says nothing of where it came from",
  );
});

test("a skill's row leads with the book in the settings mark slot, and hangs the skill's card, which says whose it is and names no file", async () => {
  await mountPage();

  restOn(rowOf("release-notes"));

  const card = document.querySelector<HTMLElement>(".ui-tooltip-card > [data-skill-card]");
  assert.equal(card?.querySelector(".ui-hover-card-name")?.textContent, "/release-notes");
  assert.equal(card?.querySelector(".ui-hover-card-sub")?.textContent, "Workspace skill");
  assert.equal(card?.querySelector('.ui-hover-card-row[data-look="detail"]'), null);
});

test("a skill a member may not change holds View alone in its ⋯, which reads its text as written and every file with its size", async () => {
  stored = [{ ...RELEASE_NOTES, manageable: false }, PR_STYLE];
  await mountPage(workspace({ role: WORKSPACE_ROLE.MEMBER }));

  assert.deepEqual(menuOf("release-notes"), ["Open"]);
  assert.deepEqual(menuOf("pr-style"), ["Edit", "Delete"]);

  await choose("release-notes", "Open");
  assert.deepEqual(sentOf(ACT_KIND.INSTALLED_SKILLS_READ), [{ skillId: RELEASE_NOTES.id }]);
  const shown = dialog();
  // Note that the skill's text lands through a query, so it is read once drawn.
  await vi.waitFor(() =>
    assert.match(shown.querySelector("pre")?.textContent ?? "", /name: pr-style[\s\S]*# PR style/u),
  );
  assert.deepEqual(
    [...shown.querySelectorAll("dt, dd")].map((each) => each.textContent),
    ["SKILL.md", "48 B", "examples/good.md", "2.0 kB"],
  );
  act(() => button("Done", shown).click());
  assert.equal(document.querySelector('[role="dialog"]') === null, true);
});

test("Delete asks first, red for a personal skill whose files go, then takes it off the page", async () => {
  await mountPage();

  await choose("pr-style", "Delete");
  const question = dialog("alertdialog");
  assert.match(question.textContent ?? "", /Its files are deleted/u);
  act(() => button("Delete skill", question).click());
  await settle();
  assert.deepEqual(sentOf(ACT_KIND.INSTALLED_SKILLS_REMOVE), [{ skillId: PR_STYLE.id }]);
  await vi.waitFor(() =>
    assert.ok(!(document.body.textContent ?? "").includes("pr-style described")),
  );
});

test("Deleting a workspace skill says everyone in the workspace loses it", async () => {
  await mountPage();

  await choose("release-notes", "Delete");
  const question = dialog("alertdialog");
  assert.match(question.textContent ?? "", /Everyone in Stage loses release-notes/u);
});

test("New skill on a group's heading opens the form on its name, creates for that group's people, and lights the row it made", async () => {
  await mountPage();

  const newIn = (title: string) =>
    button(
      "New skill",
      [...document.querySelectorAll("section")].find(
        (each) => each.querySelector("h2")?.textContent === title,
      ) ?? assert.fail(`no ${title} group`),
    );

  act(() => newIn("Stage").click());
  await settle();
  assert.equal(dialog().querySelector("h2")?.textContent, "Create skill");
  assert.ok(document.activeElement === fieldOf(SKILLS_LINE.NAME), "Name has focus");

  fill("deploy", "Deploy the app.");
  act(() => primary().click());
  await settle();

  assert.deepEqual(sentOf(ACT_KIND.INSTALLED_SKILLS_CREATE), [
    {
      workspaceId: "workspace-stage",
      scope: INSTALLED_SKILL_SCOPE.WORKSPACE,
      form: {
        name: "deploy",
        description: "",
        modelInvocable: true,
        instructions: "Deploy the app.",
      },
    },
  ]);
  await vi.waitFor(() =>
    assert.deepEqual(
      [...document.querySelectorAll(".ui-settings-row[data-landed]")].map(
        (each) => each.querySelector(".ui-settings-row-label")?.textContent,
      ),
      ["deploy"],
    ),
  );
});

test("a personal workspace lists the account's own skills alone", async () => {
  stored = [PR_STYLE];
  await mountPage(workspace({ personal: true }));

  assert.deepEqual(
    [...document.querySelectorAll("h2")].map((each) => each.textContent),
    ["Only you"],
  );
});

test("Create waits for a name by the rule and some instructions, and a name off the rule says it", async () => {
  await mountDialog();

  assert.equal(primary().disabled, true);
  fill("PR Style", "Lead with the change.");
  assert.equal(primary().disabled, true);
  assert.match(document.body.textContent ?? "", /Lowercase words joined by hyphens/u);
  typeInto(fieldOf(SKILLS_LINE.NAME), "pr-style");
  assert.equal(primary().disabled, false);
  typeInto(fieldOf(SKILLS_LINE.INSTRUCTIONS), " ");
  assert.equal(primary().disabled, true);
});

test("a SKILL.md pasted into the empty instructions fills every field, and Create sends the form", async () => {
  const written = await mountDialog();
  paste(TEXT);

  assert.equal(fieldOf(SKILLS_LINE.NAME).value, "pr-style");
  assert.equal(fieldOf(SKILLS_LINE.DESCRIPTION).value, "How PRs read here.");
  assert.equal(automatic().checked, false);
  assert.equal(fieldOf(SKILLS_LINE.INSTRUCTIONS).value, "Lead with the change.");
  assert.deepEqual(sentOf(ACT_KIND.INSTALLED_SKILLS_DRAFT), [], "a SKILL.md is read here");

  act(() => automatic().click());
  act(() => primary().click());
  await settle();
  assert.deepEqual(sentOf(ACT_KIND.INSTALLED_SKILLS_CREATE), [
    {
      workspaceId: "workspace-stage",
      scope: INSTALLED_SKILL_SCOPE.PERSONAL,
      form: {
        name: "pr-style",
        description: "How PRs read here.",
        modelInvocable: true,
        instructions: "Lead with the change.",
      },
    },
  ]);
  assert.deepEqual(
    written.map((each) => each.name),
    ["pr-style"],
  );
});

test("Fill on a source of several skills lists them to choose one, which fills the form and says its scripts are left out", async () => {
  await mountDialog();
  await fillFrom(SOURCE);

  act(() =>
    (
      [...choices()].find((each) => each.textContent?.startsWith("web-design-guidelines")) ??
      assert.fail("no web-design-guidelines to choose")
    ).click(),
  );
  await vi.waitFor(() => assert.equal(fieldOf(SKILLS_LINE.NAME).value, "web-design-guidelines"));

  assert.deepEqual(sentOf(ACT_KIND.INSTALLED_SKILLS_DRAFT), [
    { workspaceId: "workspace-stage", text: SOURCE },
    { workspaceId: "workspace-stage", text: SOURCE, skill: "web-design-guidelines" },
  ]);
  assert.equal(fieldOf(SKILLS_LINE.INSTRUCTIONS).value, "# Guidelines\n\nCheck the spacing.");
  assert.match(document.body.textContent ?? "", /This skill's scripts aren't included/u);
  assert.equal(choices().length, 0, "the list goes once one is chosen");
});

test("a Fill that found no skill says so, and leaves the form the member's to finish and Create", async () => {
  await mountDialog();
  await fillFrom("acme/empty");

  assert.match(document.body.textContent ?? "", /No skills found in acme\/empty\./u);
  fill("deploy", "Deploy the app.");
  assert.equal(primary().disabled, false);
});

test("Preview draws the instructions as Markdown", async () => {
  await mountDialog();
  fill("pr-style", "# Lead\n\nWith the **change**.");

  act(() => button("Preview").click());
  await vi.waitFor(() => assert.equal(dialog().querySelector("strong")?.textContent, "change"));
  assert.equal(dialog().querySelector("textarea[aria-required]"), null, "the editor gives way");
});

test("Edit fills the form from the skill, says what saving drops, and Save sends the change", async () => {
  await mountPage();

  await choose("pr-style", "Edit");
  await vi.waitFor(() => assert.equal(fieldOf(SKILLS_LINE.NAME).value, "pr-style"));
  assert.equal(dialog().querySelector("h2")?.textContent, "Edit skill");
  assert.equal(fieldOf(SKILLS_LINE.DESCRIPTION).value, "pr-style described");
  assert.equal(automatic().checked, false);
  assert.equal(fieldOf(SKILLS_LINE.INSTRUCTIONS).value, "# PR style");
  assert.match(
    document.body.textContent ?? "",
    /Saving keeps SKILL\.md alone; its other file is removed\./u,
  );

  typeInto(fieldOf(SKILLS_LINE.INSTRUCTIONS), "# PR style\n\nLead with the change.");
  act(() => primary().click());
  await settle();
  assert.deepEqual(sentOf(ACT_KIND.INSTALLED_SKILLS_UPDATE), [
    {
      skillId: PR_STYLE.id,
      form: {
        name: "pr-style",
        description: "pr-style described",
        modelInvocable: false,
        instructions: "# PR style\n\nLead with the change.",
      },
    },
  ]);
});

test("Edit opened again after a save reads the skill afresh, never the words from before it", async () => {
  await mountPage();

  await choose("pr-style", "Edit");
  await vi.waitFor(() => assert.equal(fieldOf(SKILLS_LINE.INSTRUCTIONS).value, "# PR style"));
  typeInto(fieldOf(SKILLS_LINE.INSTRUCTIONS), "# PR style\n\nLead with the change.");
  act(() => primary().click());
  await vi.waitFor(() => assert.equal(document.querySelectorAll('[role="dialog"]').length, 0));

  await choose("pr-style", "Edit");
  await vi.waitFor(() =>
    assert.equal(fieldOf(SKILLS_LINE.INSTRUCTIONS).value, "# PR style\n\nLead with the change."),
  );
});

test("a refused create says which skill and why in words, and keeps the form", async () => {
  refuseWrite = true;
  await mountDialog();
  fill("leaky", "export TOKEN=…");

  act(() => primary().click());
  await settle();
  assert.match(
    document.body.textContent ?? "",
    /leaky holds what looks like a credential\. A skill must never carry one\./u,
  );
  assert.ok(document.querySelector('[role="dialog"]'), "the form stands");
});

test("Everyone in the workspace is offered to a member and creates there, and not in a personal workspace", async () => {
  await mountDialog(workspace({ role: WORKSPACE_ROLE.MEMBER }));
  fill("deploy", "Deploy the app.");
  act(() => button("Everyone in Stage").click());
  act(() => primary().click());
  await settle();
  // SAFETY: a create's payload names the scope it creates in.
  assert.equal(
    (sentOf(ACT_KIND.INSTALLED_SKILLS_CREATE)[0] as { scope: string } | undefined)?.scope,
    INSTALLED_SKILL_SCOPE.WORKSPACE,
  );

  for (const root of roots.splice(0)) act(() => root.unmount());
  await mountDialog(workspace({ personal: true }));
  assert.ok(!(document.body.textContent ?? "").includes("Everyone in Stage"));
});

/** Presses Escape in the form's instructions, as a member does with the caret in them. */
function escapeInBox(): void {
  act(() => {
    fieldOf(SKILLS_LINE.INSTRUCTIONS).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
}

test("Escape with words in the form holds it open, and the next one closes it", async () => {
  let closed = 0;
  await mountDialog(workspace(), () => {
    closed += 1;
  });
  paste(TEXT);
  escapeInBox();
  assert.equal(closed, 0, "the words are held, not put away");
  assert.ok(document.querySelector('[role="dialog"]'), "the form stands");

  escapeInBox();
  assert.equal(closed, 1, "the next Escape puts it away");
});

test("a draft the service never answers says the paste could not be read, and Retry asks again", async () => {
  unreachedDrafts = 1;
  await mountDialog();
  await fillFrom(SOURCE);

  const text = document.body.textContent ?? "";
  assert.match(text, /That paste could not be read\./u);
  assert.doesNotMatch(text, /Reading/u, "a failed draft is no longer being read");

  act(() => button("Retry").click());
  await vi.waitFor(() => assert.equal(choices().length, 2));
  assert.equal(sentOf(ACT_KIND.INSTALLED_SKILLS_DRAFT).length, 2);
});
