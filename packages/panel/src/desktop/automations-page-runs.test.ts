// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AUTOMATION_CALL_FAILURE } from "@repo/features/automation-view";
import {
  AUTOMATION_FIRING,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { act } from "react";
import { test } from "vitest";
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

  assert.equal(copyFieldValue(page, "address")?.textContent, hooked.webhookUrl);
  assert.equal(copyFieldValue(page, "secret"), undefined, "no secret is shown unasked");
  act(() => button("Copy address").click());
  await settle();
  assert.deepEqual(world.copied, [hooked.webhookUrl]);
  assert.ok(copiedShown(button("Copy address")));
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

// Note that the queued run a Run now stands as is the host's to draw, and to take back on a refusal (`compose-automations.test.ts`); the window says why.
test("with Instant surfaces on, a refused Run now says why", async () => {
  world.instant = true;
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

test("with Instant surfaces on, a workspace's earlier runs that could not be read say so under the runs with Try again, which asks for them again", async () => {
  world.instant = true;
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
  const said = page.textContent?.includes("The earlier runs could not be read.");
  const asked = world.olderRunsAsked;

  act(() => button("Try again").click());
  await settle();

  assert.deepEqual(
    {
      said,
      asked,
      askedAgain: world.olderRunsAsked,
      after: page.textContent?.includes("The earlier runs could not be read."),
    },
    { said: true, asked: 1, askedAgain: 2, after: false },
  );
});
