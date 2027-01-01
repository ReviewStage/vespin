// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type ListedAgent,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { AUTOMATION_CALL_FAILURE } from "@repo/features/automation-view";
import {
  AUTOMATION_ACTION,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { SETUP_PROPOSAL_KIND } from "@repo/features/setup-proposal-wire";
import { SURFACE_KIND, SURFACE_PLATFORM, SURFACE_SOURCE } from "@repo/features/surface-open";
import { SLACK_TRIGGER_EVENT, TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { SHELL_ROOM } from "../shell-room.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import {
  automation,
  button,
  layIntegrations,
  MADE_SECRET,
  mountPages,
  pick,
  ROTATED_SECRET,
  rowOf,
  SWEEP,
  settle,
  type,
  WORKSPACE,
  world,
  writePrompt,
} from "../testing/automations-page.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
import { openedSpans, recordedSpans } from "../testing/recorded-spans.js";
import { appStateIn } from "../use-app-state.js";

function copyFieldValue(page: HTMLElement, what: string): HTMLElement | undefined {
  let at: Element | null | undefined = [...page.querySelectorAll("button")].find(
    (each) => each.getAttribute("aria-label") === `Copy ${what}`,
  );

  while (at && at !== page) {
    const value = at.querySelector<HTMLElement>("code");

    if (value !== null) return value;
    at = at.parentElement;
  }

  return undefined;
}

function copiedShown(copyButton: HTMLButtonElement): boolean {
  return copyButton.querySelector(".ui-copy-glyph")?.getAttribute("data-state") === "copied";
}

test("a webhook made in the window shows its secret once in a dialog, with Copy kept out of the app state, and gone once Done is pressed", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.NEW });
  await settle();

  pick(page, "Type", "Webhook");
  type(page.querySelector("input[aria-label='Automation name']"), "Fix Sentry alerts");
  writePrompt(page, "Fix the error the alert names.");
  act(() => button("Create automation").click());
  await settle();

  const field = copyFieldValue(document.body, "secret");
  assert.equal(field?.textContent, MADE_SECRET);
  expect(field?.closest('[role="dialog"]')?.textContent).toContain(
    "You won't be able to see this again",
  );
  expect(field?.closest(`.${REPLAY_PRIVATE}`)).not.toBeNull();
  expect(page.textContent).not.toContain(MADE_SECRET);
  expect(page.querySelector("[aria-label='Example request']")?.textContent).toContain(
    "Authorization: Bearer <YOUR_SECRET>",
  );
  assert.ok(
    !JSON.stringify(appStateIn(testQueryClientNow()) ?? {}).includes(MADE_SECRET),
    "no app state holds it",
  );
  act(() => button("Copy secret").click());
  await settle();
  assert.deepEqual(world.copied, [MADE_SECRET]);
  assert.ok(copiedShown(button("Copy secret")));

  act(() => button("Done").click());
  assert.equal(copyFieldValue(document.body, "secret"), undefined);
  assert.ok(!(page.ownerDocument.body.innerHTML ?? "").includes(MADE_SECRET), "it is gone");
  assert.ok(button("New secret"), "a new secret is the only way to another");
});

test("a proposal made into a webhook shows its secret, with nothing left to save, once it is created", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST });
  await settle();

  act(() =>
    world.editProposal?.("proposal-1", {
      kind: SETUP_PROPOSAL_KIND.AUTOMATION,
      runsOn: null,
      request: {
        name: "Fix Sentry alerts",
        trigger: {
          kind: AUTOMATION_TRIGGER.SCHEDULE,
          cron: "30 6 * * 2",
          timezone: "Asia/Tokyo",
        },
        action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Fix the error the alert names." },
      },
    }),
  );
  await settle();
  pick(page, "Type", "Webhook");
  act(() => button("Create automation").click());
  await settle();

  expect(world.creates).toMatchObject([
    { proposal: "proposal-1", trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK } },
  ]);
  expect(copyFieldValue(document.body, "secret")?.textContent).toBe(MADE_SECRET);
  expect(page.textContent).not.toContain("Unsaved changes");
});

test("a new secret, asked for first, is shown once on the page that asked, and is gone once the page is left", async () => {
  const hooked = automation(8, {
    name: "Fix Sentry alerts",
    trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
    webhookUrl: "https://vespin.dev/api/automations/hooked/webhook",
  });

  world.standing = [hooked];
  const page = mountPages({ kind: AUTOMATIONS_PAGE.EDIT, automationId: hooked.id });
  await settle();

  assert.equal(copyFieldValue(page, "URL")?.textContent, hooked.webhookUrl);
  assert.equal(copyFieldValue(document.body, "secret"), undefined, "no secret is shown unasked");
  act(() => button("Copy URL").click());
  await settle();
  assert.deepEqual(world.copied, [hooked.webhookUrl]);
  assert.ok(copiedShown(button("Copy URL")));
  act(() => button("New secret").click());
  await settle();
  assert.deepEqual(world.secretsAsked, [], "nothing is replaced before the developer says so");
  act(() => {
    const confirm = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button'),
    ].find((each) => each.textContent === "Make secret");

    assert.ok(confirm, "the dialog asks first");
    confirm.click();
  });
  await settle();

  assert.deepEqual(world.copied, [hooked.webhookUrl]);
  assert.deepEqual(world.secretsAsked, [hooked.id]);
  assert.equal(copyFieldValue(document.body, "secret")?.textContent, ROTATED_SECRET);
  assert.match(page.textContent ?? "", /keep secrets out of it/u);

  act(() => button("Done").click());
  act(() => button("Automations").click());
  await settle();
  act(() => rowOf(page, "Fix Sentry alerts").querySelector<HTMLButtonElement>("button")?.click());
  await settle();
  assert.equal(copyFieldValue(document.body, "secret"), undefined, "never shown again");
  assert.ok(!(page.ownerDocument.body.innerHTML ?? "").includes(ROTATED_SECRET));
});

test("an automation whose runs land on the Chief of Staff names it in the Manager column, and its next run without repeating the head", async () => {
  const chief: ListedAgent = {
    id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
    taskId: null,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title: "Chief of Staff",
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    workspaceId: "workspace-acme",
    repository: null,
    kind: AGENT_KIND.MANAGER,
    managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  };

  vi.useFakeTimers({ now: new Date(2026, 10, 19, 12), toFake: ["Date"] });
  onTestFinished(() => void vi.useRealTimers());
  world.liveAgents = [chief];
  world.standing = [
    automation(4, {
      name: "Weekday check-in",
      nextRunAt: new Date(2026, 10, 20, 9).getTime(),
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: chief.id },
    }),
  ];
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST });
  await settle();

  const row = rowOf(page, "Weekday check-in");
  assert.match(row.textContent ?? "", /Chief of Staff/);
  assert.equal(row.querySelector(".automation-row-when")?.textContent, "Tomorrow 9:00 AM");
});

test("a refused Run now says why", async () => {
  world.runHeld = true;
  const page = mountPages({ kind: AUTOMATIONS_PAGE.EDIT, automationId: SWEEP.id });
  await settle();

  act(() => button("Run now").click());
  await settle();
  act(() => world.answerRun?.(AUTOMATION_CALL_FAILURE.NOT_PERMITTED));
  await settle();

  assert.equal(
    page.querySelector("[role='alert']")?.textContent,
    "Only its creator, or the workspace's owners and admins, can run it.",
  );
});

test("a workspace's earlier runs that could not be read say so under the runs with Try again, which asks for them again", async () => {
  world.workspaceRuns = [
    {
      id: "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d",
      firing: { kind: AUTOMATION_FIRING.MANUAL },
      status: AUTOMATION_RUN_STATUS.SKIPPED,
      reason: null,
      agent: null,
      firedAt: 1,
      settledAt: 2,
      automation: { id: SWEEP.id, name: SWEEP.name },
    },
  ];
  world.olderRunsAnswers = [{ failure: AUTOMATION_CALL_FAILURE.UNANSWERED }];
  const page = mountPages({ kind: AUTOMATIONS_PAGE.RUNS });
  await settle();
  const said = page.textContent?.includes("Couldn't load the earlier runs.");
  const asked = world.olderRunsAsked;

  act(() => button("Try again").click());
  await settle();

  assert.deepEqual(
    {
      said,
      asked,
      askedAgain: world.olderRunsAsked,
      after: page.textContent?.includes("Couldn't load the earlier runs."),
    },
    { said: true, asked: 1, askedAgain: 2, after: false },
  );
});

test("Back from a run opened under Failed lands on the runs with Failed still chosen", async () => {
  const digest = automation(2, { name: "Morning digest" });
  world.workspaceRuns = [
    {
      id: "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f",
      firing: { kind: AUTOMATION_FIRING.MANUAL },
      status: AUTOMATION_RUN_STATUS.SKIPPED,
      reason: null,
      agent: null,
      firedAt: 2,
      settledAt: 3,
      automation: { id: digest.id, name: digest.name },
    },
    {
      id: "4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f7a",
      firing: { kind: AUTOMATION_FIRING.MANUAL },
      status: AUTOMATION_RUN_STATUS.FAILED,
      reason: null,
      agent: null,
      firedAt: 1,
      settledAt: 2,
      automation: { id: SWEEP.id, name: SWEEP.name },
    },
  ];
  const page = mountPages({ kind: AUTOMATIONS_PAGE.RUNS });
  await settle();

  const shown = () => [
    ...page.querySelectorAll<HTMLElement>("[aria-label='Runs shown'] [role=radio]"),
  ];

  const chosen = () =>
    shown().find((each) => each.getAttribute("aria-checked") === "true")?.textContent;

  const rows = () =>
    [...page.querySelectorAll("[aria-label='Runs'] .ui-list-row-lead")].map(
      (lead) => lead.textContent,
    );

  act(() =>
    shown()
      .find((each) => each.textContent?.startsWith("Failed"))
      ?.click(),
  );
  await settle();
  const picked = { chosen: chosen(), rows: rows() };

  act(() => page.querySelector<HTMLElement>("[aria-label='Runs'] .ui-list-row button")?.click());
  await settle();
  const left = world.windowPath().endsWith(`/automation/${SWEEP.id}`);

  act(() => world.back());
  await settle();

  expect({ picked, left, back: { chosen: chosen(), rows: rows() } }).toEqual({
    picked: { chosen: "Failed1", rows: [SWEEP.name] },
    left: true,
    back: { chosen: "Failed1", rows: [SWEEP.name] },
  });
});

test("Send test payload popover sends custom payload and 1-click Replay last payload replays the latest webhook run", async () => {
  const webhookRunId = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

  const hooked = automation(9, {
    name: "Stripe disputes",
    trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
    webhookUrl: "https://vespin.dev/api/automations/webhook?id=hooked",
  });

  world.standing = [hooked];
  world.runs = [
    {
      id: webhookRunId,
      firing: { kind: AUTOMATION_FIRING.WEBHOOK, bytes: 1434 },
      status: AUTOMATION_RUN_STATUS.STARTED,
      reason: null,
      agent: null,
      firedAt: 5,
      settledAt: 5,
    },
  ];

  const page = mountPages({ kind: AUTOMATIONS_PAGE.EDIT, automationId: hooked.id });
  await settle();

  expect(page.textContent).toContain("1.4 KB");

  act(() => button("Replay last payload").click());
  await settle();

  expect(world.runRequests).toEqual([
    { automationId: hooked.id, payload: undefined, replayRunId: webhookRunId },
  ]);

  act(() => button("Send test payload").click());
  await settle();

  const textarea = page.querySelector<HTMLTextAreaElement>("textarea[aria-label='Payload body']");
  expect(textarea).not.toBeNull();
  type(textarea, '{"event":"dispute.created"}');

  act(() => button("Send").click());
  await settle();

  expect(world.runRequests[1]).toEqual({
    automationId: hooked.id,
    payload: '{"event":"dispute.created"}',
    replayRunId: undefined,
  });
  expect(page.querySelector("textarea[aria-label='Payload body']")).toBeNull();
});

const slackTrigger = (channel: readonly string[]) => ({
  kind: AUTOMATION_TRIGGER.INTEGRATION,
  provider: TRIGGER_PROVIDER.SLACK,
  event: SLACK_TRIGGER_EVENT.MESSAGE_POSTED,
  filters: { channel },
});

test("a Slack trigger's channels are picked in the list, which names a saved id, stays open, and unpicks a channel it doesn't list", async () => {
  world.slackChannels = ["feedback", "general", "releases"].map((name, index) => ({
    id: `C000${index}`,
    name,
    private: false,
    joined: name === "general",
  }));

  const listening = automation(7, { trigger: slackTrigger(["C0001", "#founders"]) });
  world.standing = [listening];

  const page = mountPages({ kind: AUTOMATIONS_PAGE.EDIT, automationId: listening.id });
  await settle();

  button("Channels: #general, #founders");
  pick(page, "Channels", "#founders");
  expect(document.querySelector("[role=listbox]")?.getAttribute("aria-multiselectable")).toBe(
    "true",
  );

  type(document.querySelector("input[placeholder='Search channels']"), "Releases");
  expect(document.body.textContent).not.toContain("Add #releases");
  type(document.querySelector("input[placeholder='Search channels']"), "C0002");
  expect(document.body.textContent).toContain("#releases");
  expect(document.body.textContent).not.toContain("Add C0002");
  type(document.querySelector("input[placeholder='Search channels']"), "#feedback, #releases");
  expect(document.body.textContent).not.toContain("Add #");
  type(document.querySelector("input[placeholder='Search channels']"), "Customer-escalations");
  act(() => button("Add #customer-escalations").click());
  button("Channels: 2 channels");

  act(() => button("Save").click());
  await settle();

  expect(world.changes).toEqual([
    {
      automationId: listening.id,
      change: { trigger: slackTrigger(["C0001", "#customer-escalations"]) },
    },
  ]);
});

test("without Slack's channel list, a channel saved by its id can still be unpicked, and one typed by its id is saved as typed", async () => {
  const listening = automation(7, { trigger: slackTrigger(["C0123456789"]) });
  world.standing = [listening];

  const page = mountPages({ kind: AUTOMATIONS_PAGE.EDIT, automationId: listening.id });
  await settle();

  pick(page, "Channels", "Unlisted channel");
  type(document.querySelector("input[placeholder='Search channels']"), "G0123456789");
  act(() => button("Add G0123456789").click());
  act(() => button("Save").click());
  await settle();

  expect(world.changes).toEqual([
    { automationId: listening.id, change: { trigger: slackTrigger(["G0123456789"]) } },
  ]);
});

test("an automation that runs once saves the day picked from the calendar, which offers none before today", async () => {
  vi.useFakeTimers({ now: new Date("2026-11-20T12:00:00.000Z"), toFake: ["Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const page = mountPages({ kind: AUTOMATIONS_PAGE.NEW });
  await settle();

  const day = (wanted: string) => {
    const found = page.querySelector<HTMLButtonElement>(`[data-day="${wanted}"]`);
    assert.ok(found, `no day ${wanted}`);

    return found;
  };

  pick(page, "Runs", "Once");
  type(page.querySelector("input[aria-label='Automation name']"), "Ship the release");
  writePrompt(page, "Ship the release.");
  act(() => button("Date, Saturday, November 21, 2026").click());
  const yesterday = day("2026-11-19").getAttribute("aria-disabled");
  act(() => day("2026-11-27").click());
  act(() => button("Create automation").click());
  await settle();

  expect([yesterday, world.creates.map((created) => created.trigger)]).toEqual([
    "true",
    [expect.objectContaining({ at: expect.stringMatching(/^2026-11-27T/u) })],
  ]);
});

const slackOption = () =>
  [...document.querySelectorAll<HTMLElement>("[role=option]")].find((each) =>
    each.textContent?.startsWith("Slack"),
  );

test("picking Slack while the workspace hasn't connected it starts the install, again on a second pick, and connecting leaves the picked trigger standing", async () => {
  const page = mountPages(
    { kind: AUTOMATIONS_PAGE.EDIT, automationId: SWEEP.id },
    { ...WORKSPACE, role: WORKSPACE_ROLE.OWNER },
  );

  await settle();
  act(() => button("Type").click());
  expect(slackOption()?.textContent).toBe("SlackConnect");
  act(() => slackOption()?.click());
  await settle();
  expect(world.slackInstalls).toEqual([WORKSPACE.id]);
  expect(page.textContent).toContain("Slack isn't connected.");

  pick(page, "Type", "Slack");
  await settle();
  expect(world.slackInstalls).toEqual([WORKSPACE.id, WORKSPACE.id]);

  act(() => button("Connect").click());
  await settle();
  expect(world.slackInstalls).toHaveLength(3);

  world.slackChannels = [];
  act(() => layIntegrations(WORKSPACE.id));
  await settle();
  expect(page.textContent).not.toContain("Slack isn't connected.");

  act(() => button("Type").click());
  expect(slackOption()?.textContent).toBe("Slack");
  act(() => slackOption()?.click());
  await settle();
  expect(world.slackInstalls).toHaveLength(3);
});

test("a member who can't connect Slack is told who can, and picking it installs nothing", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.EDIT, automationId: SWEEP.id });
  await settle();

  act(() => button("Type").click());
  expect(slackOption()?.textContent).toBe("Slack");
  act(() => slackOption()?.click());
  await settle();

  expect(page.textContent).toContain("An owner or admin needs to connect Slack to this workspace.");
  expect(() => button("Connect")).toThrow();
  expect(world.slackInstalls).toEqual([]);
});

test("a phone searches its automations by name or trigger and starts a new one from the bar", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST }, WORKSPACE, SHELL_ROOM.NARROW);
  await settle();

  const names = () =>
    [...page.querySelectorAll(".automation-row-name")].map((each) => each.textContent);

  const search = () =>
    page.querySelector<HTMLInputElement>("input[aria-label='Search automations']");

  const all = names();
  expect(all.length).toBe(3);

  type(search(), "DIGEST morning");
  expect(names()).toEqual(["Morning digest"]);
  expect(page.textContent).not.toContain("Suggested");

  type(search(), "weekdays");
  expect(names()).toEqual(all);

  type(search(), "nothing like it");
  expect(names()).toEqual([]);
  expect(page.textContent).toContain("No automations match.");

  act(() => button("Clear search").click());
  expect(names()).toEqual(all);

  act(() => button("New automation").click());
  await settle();
  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automations/new`);
});

test("a phone with no automations says a search matched none, without its suggestions", async () => {
  world.standing = [];
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST }, WORKSPACE, SHELL_ROOM.NARROW);
  await settle();
  expect(page.textContent).toContain("Suggested");

  type(page.querySelector("input[aria-label='Search automations']"), "digest");
  expect(page.textContent).toContain("No automations match.");
  expect(page.textContent).not.toContain("Suggested");
});

test("a wide window draws no search over its automations", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST });
  await settle();

  expect(page.querySelector("input[aria-label='Search automations']")).toBeNull();
  expect(button("New automation").textContent).toBe("New automation");
});

const NARROW_LIST = [
  { kind: AUTOMATIONS_PAGE.LIST },
  WORKSPACE,
  SHELL_ROOM.NARROW,
] as const satisfies Parameters<typeof mountPages>;

function openRow(page: HTMLElement, name: string): void {
  const press = rowOf(page, name).querySelector(".automation-row-name")?.closest("button");
  assert.ok(press, `${name}'s row presses`);
  act(() => press.click());
}

function pressNamed(page: HTMLElement, words: string): HTMLButtonElement {
  const found = [...page.querySelectorAll<HTMLButtonElement>("[data-card-press]")].find((each) => {
    const label = each.getAttribute("aria-labelledby");

    return label !== null && document.getElementById(label)?.textContent === words;
  });

  assert.ok(found, `${words} presses`);

  return found;
}

const nameField = (page: HTMLElement) =>
  page.querySelector<HTMLInputElement>("input[aria-label='Automation name']");

function sweepRun(n: number): (typeof world.runs)[number] {
  return {
    id: `1c2d3e4f-5a6b-4c7d-8e9f-${String(n).padStart(12, "0")}`,
    firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: n },
    status: AUTOMATION_RUN_STATUS.STARTED,
    reason: null,
    agent: {
      id: `8c1a6a4f-3d2e-4d8b-8b66-${String(n).padStart(12, "0")}`,
      title: `Sweep ${n}`,
      status: AGENT_STATUS.COMPLETED,
    },
    firedAt: n,
    settledAt: n,
  };
}

test("a phone's automation row opens a read-only page that turns it off, runs it, and goes back to the list", async () => {
  world.runs = [sweepRun(1)];
  const page = mountPages(...NARROW_LIST);
  await settle();
  openRow(page, SWEEP.name);
  await settle();

  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automation/${SWEEP.id}`);
  expect(nameField(page)).toBeNull();
  expect([...page.querySelectorAll("h2")].map((each) => each.textContent)).toEqual([
    "Trigger",
    "Prompt",
    "Recent runs",
  ]);
  expect(page.textContent).toContain("For Acme");
  expect(page.textContent).toContain("Triage today's issues.");
  expect(page.textContent).toContain("In acme/ledger");
  expect(page.textContent).toContain("Sweep 1");
  expect(page.textContent).not.toContain("All runs");

  act(() => button(`Turn off ${SWEEP.name}`).click());
  await settle();
  expect(world.changes).toEqual([{ automationId: SWEEP.id, change: { enabled: false } }]);
  expect(button(`Turn on ${SWEEP.name}`).getAttribute("aria-checked")).toBe("false");

  act(() => pressNamed(page, "Run now").click());
  await settle();
  expect(world.runRequests.map((each) => each.automationId)).toEqual([SWEEP.id]);

  act(() => button("Automations").click());
  await settle();
  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automations`);
  expect(rowOf(page, SWEEP.name)).toBeTruthy();
});

test("Edit on a phone's automation opens the editor, whose unsaved changes ask before Back drops them", async () => {
  const page = mountPages(...NARROW_LIST);
  await settle();
  openRow(page, SWEEP.name);
  await settle();
  act(() => button("Edit").click());
  await settle();

  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automation/${SWEEP.id}/edit`);
  expect(nameField(page)?.value).toBe(SWEEP.name);

  type(nameField(page), "Morning sweep");
  act(() => button(SWEEP.name).click());
  await settle();
  expect(document.body.textContent).toContain("Leave with unsaved changes?");
  expect(nameField(page)?.value).toBe("Morning sweep");

  act(() => button("Leave").click());
  await settle();
  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automation/${SWEEP.id}`);
  expect(nameField(page)).toBeNull();
});

test("a phone lists an automation's ten latest runs and opens the rest from All runs", async () => {
  world.runs = Array.from({ length: 11 }, (_, at) => sweepRun(11 - at));
  const page = mountPages(...NARROW_LIST);
  await settle();
  openRow(page, SWEEP.name);
  await settle();

  expect(page.querySelectorAll("[aria-label='Recent runs'] li")).toHaveLength(10);

  act(() => pressNamed(page, "All runs").click());
  await settle();
  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automation/${SWEEP.id}/runs`);
  expect(page.querySelectorAll(".automation-runs-screen [aria-label='Runs'] li")).toHaveLength(11);

  act(() => button(SWEEP.name).click());
  await settle();
  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automation/${SWEEP.id}`);
  expect(nameField(page)).toBeNull();
});

test("a wide window's automation row still opens the editor", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST });
  await settle();
  openRow(page, SWEEP.name);
  await settle();

  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automation/${SWEEP.id}`);
  expect(nameField(page)?.value).toBe(SWEEP.name);
});

test("narrowing a wide window keeps its editor and unsaved changes", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.EDIT, automationId: SWEEP.id });
  await settle();
  type(nameField(page), "Morning sweep");
  act(() => world.resize(SHELL_ROOM.NARROW));
  await settle();

  expect(nameField(page)?.value).toBe("Morning sweep");
});

test("Back from a phone's editor returns to the read-only page after the window was wide", async () => {
  const page = mountPages(...NARROW_LIST);
  await settle();
  openRow(page, SWEEP.name);
  await settle();
  act(() => button("Edit").click());
  await settle();
  act(() => world.resize(SHELL_ROOM.WIDE));
  await settle();
  act(() => world.resize(SHELL_ROOM.NARROW));
  await settle();
  act(() => button(SWEEP.name).click());
  await settle();

  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automation/${SWEEP.id}`);
  expect(nameField(page)).toBeNull();
});

const barActs = (page: HTMLElement) =>
  [...page.querySelectorAll<HTMLElement>(".automation-editor-screen .ui-toolbar button")].map(
    (each) => each.getAttribute("aria-label") ?? each.textContent,
  );

test("a phone's editor bar holds only Back and Save, which returns to the read-only page", async () => {
  const page = mountPages(...NARROW_LIST);
  await settle();
  openRow(page, SWEEP.name);
  await settle();
  act(() => button("Edit").click());
  await settle();

  expect(barActs(page)).toEqual([SWEEP.name, "Save"]);
  expect(button("Save").disabled).toBe(true);

  type(nameField(page), "Morning sweep");
  act(() => button("Save").click());
  await settle();

  expect(world.changes).toEqual([{ automationId: SWEEP.id, change: { name: "Morning sweep" } }]);
  expect(document.body.textContent).not.toContain("Leave with unsaved changes?");
  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automation/${SWEEP.id}`);
  expect(nameField(page)).toBeNull();
  expect(page.textContent).toContain("Morning sweep");

  act(() => button("Automations").click());
  await settle();
  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automations`);
});

test("Create on a phone shows a webhook's secret before the read-only page", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.NEW }, WORKSPACE, SHELL_ROOM.NARROW);
  await settle();
  expect(barActs(page)).toEqual(["Automations", "Create"]);

  pick(page, "Type", "Webhook");
  type(nameField(page), "Fix Sentry alerts");
  writePrompt(page, "Fix the error the alert names.");
  act(() => button("Create").click());
  await settle();

  expect(copyFieldValue(document.body, "secret")?.textContent).toBe(MADE_SECRET);
  expect(nameField(page)).not.toBeNull();

  act(() => button("Done").click());
  await settle();
  expect(nameField(page)).toBeNull();
  expect(button("Edit")).toBeTruthy();
});

test("saving in a window narrowed over its editor lands on the read-only page", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.EDIT, automationId: SWEEP.id });
  await settle();
  type(nameField(page), "Morning sweep");
  act(() => world.resize(SHELL_ROOM.NARROW));
  await settle();
  act(() => button("Save").click());
  await settle();

  expect(world.windowPath()).toBe(`/${WORKSPACE.id}/automation/${SWEEP.id}`);
  expect(nameField(page)).toBeNull();
  expect(button("Edit")).toBeTruthy();
});

test("the automations list, its runs, and one automation each time their own open, with only how many rows they drew", async () => {
  const recorded = recordedSpans(SURFACE_PLATFORM.DESKTOP);
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST });
  await settle();
  act(() => rowOf(page, SWEEP.name).querySelector<HTMLButtonElement>("button")?.click());
  await settle();
  act(() => button("Automations").click());
  await settle();

  const runs = [...page.querySelectorAll<HTMLElement>('[role="radio"]')].find((each) =>
    each.textContent?.startsWith("Runs"),
  );

  act(() => runs?.click());
  await settle();

  const open = { kind: SURFACE_KIND.AUTOMATIONS, switched: true };
  const rows = openedSpans(recorded).map(({ source: _source, ...each }) => each);
  assert.deepEqual(rows, [
    { ...open, rows: world.standing.length },
    { ...open, rows: 1 },
    { ...open, rows: world.standing.length },
    { ...open, rows: world.workspaceRuns.length },
  ]);
  expect(openedSpans(recorded)[2]?.source).toBe(SURFACE_SOURCE.LOCAL);
  expect(JSON.stringify(recorded.map((span) => span.attributes()))).not.toContain(SWEEP.name);
});

test("runs come back to on only the failed ones count just those in their open", async () => {
  const recorded = recordedSpans(SURFACE_PLATFORM.DESKTOP);

  const run = {
    firing: { kind: AUTOMATION_FIRING.MANUAL },
    reason: null,
    agent: null,
    firedAt: 1,
    settledAt: 2,
    automation: { id: SWEEP.id, name: SWEEP.name },
  } as const;

  world.workspaceRuns = [
    {
      ...run,
      id: "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f",
      status: AUTOMATION_RUN_STATUS.SKIPPED,
    },
    { ...run, id: "4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f7a", status: AUTOMATION_RUN_STATUS.FAILED },
  ];
  const page = mountPages({ kind: AUTOMATIONS_PAGE.RUNS });
  await settle();

  act(() =>
    [...page.querySelectorAll<HTMLElement>("[aria-label='Runs shown'] [role=radio]")]
      .find((each) => each.textContent?.startsWith("Failed"))
      ?.click(),
  );
  await settle();
  act(() => page.querySelector<HTMLElement>("[aria-label='Runs'] .ui-list-row button")?.click());
  await settle();
  act(() => world.back());
  await settle();

  const opens = openedSpans(recorded);
  assert.deepEqual([opens.at(0)?.rows, opens.at(-1)?.rows], [2, 1]);
});
