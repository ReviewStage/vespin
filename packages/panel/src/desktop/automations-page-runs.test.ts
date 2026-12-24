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
import { SLACK_TRIGGER_EVENT, TRIGGER_PROVIDER } from "@repo/features/trigger-catalog";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act } from "react";
import { expect, test } from "vitest";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import {
  automation,
  button,
  MADE_SECRET,
  mountPages,
  pick,
  ROTATED_SECRET,
  rowOf,
  SWEEP,
  settle,
  type,
  world,
  writePrompt,
} from "../testing/automations-page.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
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

test("a webhook made in the window shows its secret once, with Copy kept out of the app state, and gone once Done is pressed", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.NEW });
  await settle();

  pick(page, "Type", "Webhook");
  type(page.querySelector("input[aria-label='Automation name']"), "Fix Sentry alerts");
  writePrompt(page, "Fix the error the alert names.");
  act(() => button("Create automation").click());
  await settle();

  const field = copyFieldValue(page, "secret");
  assert.equal(field?.textContent, MADE_SECRET);
  assert.match(page.textContent ?? "", /You won't be able to see this again/u);
  assert.ok(
    !JSON.stringify(appStateIn(testQueryClientNow()) ?? {}).includes(MADE_SECRET),
    "no app state holds it",
  );
  act(() => button("Copy secret").click());
  await settle();
  assert.deepEqual(world.copied, [MADE_SECRET]);
  assert.ok(copiedShown(button("Copy secret")));

  act(() => button("Done").click());
  assert.equal(copyFieldValue(page, "secret"), undefined);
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
  expect(copyFieldValue(page, "secret")?.textContent).toBe(MADE_SECRET);
  expect(page.textContent).not.toContain("Unsaved changes");
});

test("a shown secret is let go of once the automation is saved as anything but a webhook", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.NEW });
  await settle();
  pick(page, "Type", "Webhook");
  type(page.querySelector("input[aria-label='Automation name']"), "Fix Sentry alerts");
  writePrompt(page, "Fix the error the alert names.");
  act(() => button("Create automation").click());
  await settle();
  assert.equal(copyFieldValue(page, "secret")?.textContent, MADE_SECRET);

  pick(page, "Type", "Schedule");
  act(() => button("Save").click());
  await settle();
  pick(page, "Type", "Webhook");

  assert.equal(copyFieldValue(page, "secret"), undefined);
  assert.ok(!(page.ownerDocument.body.innerHTML ?? "").includes(MADE_SECRET));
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
  assert.equal(copyFieldValue(page, "secret"), undefined, "no secret is shown unasked");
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
  assert.equal(copyFieldValue(page, "secret")?.textContent, ROTATED_SECRET);
  assert.match(page.textContent ?? "", /keep secrets out of it/u);

  act(() => button("Automations").click());
  await settle();
  act(() => rowOf(page, "Fix Sentry alerts").querySelector<HTMLButtonElement>("button")?.click());
  await settle();
  assert.equal(copyFieldValue(page, "secret"), undefined, "never shown again");
  assert.ok(!(page.ownerDocument.body.innerHTML ?? "").includes(ROTATED_SECRET));
});

test("an automation whose runs land on the Chief of Staff names it in the Manager column", async () => {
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

  world.liveAgents = [chief];
  world.standing = [
    automation(4, {
      name: "Weekday check-in",
      target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: chief.id },
    }),
  ];
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST });
  await settle();

  assert.match(rowOf(page, "Weekday check-in").textContent ?? "", /Chief of Staff/);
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

test("webhook curl snippet includes live secret only during reveal wrapped in ReplayPrivate and falls back to placeholder", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.NEW });
  await settle();

  pick(page, "Type", "Webhook");
  type(page.querySelector("input[aria-label='Automation name']"), "Stripe disputes");
  writePrompt(page, "Inspect the Stripe dispute payload.");
  act(() => button("Create automation").click());
  await settle();

  const curlCard = page.querySelector("[aria-label='Example request']");
  expect(curlCard).not.toBeNull();
  expect(curlCard?.textContent).toContain(`Authorization: Bearer ${MADE_SECRET}`);
  expect(curlCard?.closest(`.${REPLAY_PRIVATE}`)).not.toBeNull();

  act(() => button("Done").click());
  const curlAfterDone = page.querySelector("[aria-label='Example request']");
  expect(curlAfterDone?.textContent).toContain("Authorization: Bearer <YOUR_SECRET>");
  expect(curlAfterDone?.textContent).not.toContain(MADE_SECRET);
  expect(page.ownerDocument.body.innerHTML).not.toContain(MADE_SECRET);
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
