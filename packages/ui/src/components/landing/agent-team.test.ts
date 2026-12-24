// @vitest-environment jsdom

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { LandingDelegation } from "./landing-delegation.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const PROMPT = "Build a team to ship invite links";

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.removeAttribute("style");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function phase(): string | undefined {
  return container.querySelector<HTMLElement>("[data-phase]")?.dataset["phase"];
}

async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function draw(): Promise<void> {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  await act(async () => root.render(createElement(LandingDelegation)));
}

test("the prompt types itself, is sent, brings up the team, and starts over", async () => {
  await draw();
  assert.equal(phase(), "typing");
  assert.ok(!container.textContent?.includes("Build"));

  await pass(500 + 5 * 22);
  assert.ok(container.textContent?.includes("Build"));
  assert.ok(!container.textContent?.includes(PROMPT));

  await pass(28 * 22 + 420);
  assert.equal(phase(), "sent");
  assert.ok(container.textContent?.includes(PROMPT));

  await pass(385);
  assert.equal(phase(), "team");

  await pass(315 + 480 + 500 + 2600);
  assert.equal(phase(), "reset");

  await pass(600);
  assert.equal(phase(), "typing");
  assert.ok(!container.textContent?.includes("Build"));
});

test("held motion stands still on the finished team", async () => {
  document.body.style.setProperty("--ui-duration-fast", "1ms");
  await draw();
  await pass(0);

  assert.equal(phase(), "team");
  assert.ok(container.textContent?.includes(PROMPT));

  await pass(20_000);
  assert.equal(phase(), "team");
});
