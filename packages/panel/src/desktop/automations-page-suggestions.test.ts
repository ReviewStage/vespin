// @vitest-environment jsdom

import { AUTOMATION_PRESET } from "@repo/features/automation-presets";
import { AUTOMATION_CALL_FAILURE } from "@repo/features/automation-view";
import { act } from "react";
import { expect, test } from "vitest";
import { SHELL_ROOM } from "../shell-room.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import {
  button,
  layStanding,
  mountPages,
  settle,
  WORKSPACE,
  world,
} from "../testing/automations-page.js";

const suggestions = (page: HTMLElement) =>
  page.querySelector(".automation-suggestions")?.textContent ?? "";

test("Add makes the suggested automation at once, and Undo deletes it and offers it again", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST });
  await settle();

  act(() => button("Add").click());
  await settle();
  expect(world.creates).toMatchObject([
    { name: "Memory digest", preset: AUTOMATION_PRESET.MEMORY_DIGEST, repositories: [] },
  ]);
  expect(suggestions(page)).toContain("Added");

  const [made] = world.standing;
  act(() => button("Undo").click());
  await settle();
  expect(world.deletes).toEqual([made?.id]);
  expect(button("Add")).toBeDefined();
  expect(suggestions(page)).not.toContain("Added");
});

test("an Undo the service refuses leaves the suggestion added", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST });
  await settle();
  act(() => button("Add").click());
  await settle();

  world.deleteRefusal = AUTOMATION_CALL_FAILURE.UNANSWERED;
  act(() => button("Undo").click());
  await settle();
  expect(world.deletes).toEqual([]);
  expect(suggestions(page)).toContain("Added");
});

test("a dismissed suggestion goes, and its toast's Undo brings it back", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST });
  await settle();
  expect(suggestions(page)).toContain("Memory digest");

  act(() => button("Dismiss Memory digest").click());
  await settle();
  expect(suggestions(page)).not.toContain("Memory digest");
  expect(suggestions(page)).toContain("Triage a red main");

  act(() => button("Undo").click());
  await settle();
  expect(suggestions(page)).toContain("Memory digest");
});

test("a suggestion added in one workspace is still offered in another", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST });
  await settle();
  act(() => button("Add").click());
  await settle();
  expect(suggestions(page)).toContain("Added");

  world.standing = [];
  act(() => world.moveTo?.({ ...WORKSPACE, id: "workspace-other", name: "Other" }));
  await settle();
  expect(suggestions(page)).toContain("Memory digest");
  expect(suggestions(page)).not.toContain("Added");
});

test("a narrow window shows one suggestion at a time, and paging keeps focus on the arrow", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST }, WORKSPACE, SHELL_ROOM.NARROW);
  await settle();
  expect(suggestions(page)).toContain("Memory digest");
  expect(suggestions(page)).not.toContain("Triage a red main");

  button("Next suggestion").focus();
  act(() => button("Next suggestion").click());
  await settle();
  expect(suggestions(page)).toContain("Triage a red main");
  expect(suggestions(page)).not.toContain("Memory digest");
  expect(document.activeElement).toBe(button("Next suggestion"));
});

test("an added suggestion whose automation is deleted elsewhere is offered again", async () => {
  const page = mountPages({ kind: AUTOMATIONS_PAGE.LIST });
  await settle();
  act(() => button("Add").click());
  await settle();
  expect(suggestions(page)).toContain("Added");

  world.standing = [];
  act(() => layStanding());
  await settle();
  expect(suggestions(page)).not.toContain("Added");
  expect(button("Add")).toBeDefined();
});
