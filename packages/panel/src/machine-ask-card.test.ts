// @vitest-environment jsdom

import type { MachineAskLine } from "@repo/features/machine-ask-live";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MachineAskCard } from "./machine-ask-card.js";
import { fakeActPort, heldUntilClosed } from "./testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "./testing/app-platform.js";
import { signedInAs } from "./testing/app-state.js";
import { advanceFakeTimers, withQueryClient, writeAppState } from "./testing/copy-feedback.js";

const NOW = Date.parse("2026-12-30T12:00:00Z");

const ACCOUNT = { id: "user-ada", email: "ada@example.com", name: "Ada" };

const MACHINE = {
  id: "3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b",
  name: "Ada's Mac",
  host: true,
  listening: true,
  isDefault: true,
};

const ASK: MachineAskLine = {
  id: "ask-1",
  deviceId: MACHINE.id,
  subject: { command: "ls" },
  askedAt: NOW,
  expiresAt: NOW + 60_000,
  lapsed: false,
};

let root: Root;

let machinesFollows = 0;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  fakeAppPlatform(QUIET_PANEL);
  machinesFollows = 0;
  fakeActPort({
    [ACT_KIND.MACHINES_FOLLOW]: () => {
      machinesFollows += 1;

      return heldUntilClosed<typeof ACT_KIND.MACHINES_FOLLOW>(() => {
        machinesFollows -= 1;
      });
    },
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  Reflect.deleteProperty(Element.prototype, "getAnimations");
  vi.useRealTimers();
});

async function hold(asks: readonly MachineAskLine[]): Promise<void> {
  act(() =>
    writeAppState({
      ...signedInAs(ACCOUNT),
      machineAsks: { [ACCOUNT.id]: { rows: asks } },
      machines: { [ACCOUNT.id]: { rows: [MACHINE] } },
    }),
  );
  await advanceFakeTimers(0);
}

async function draw(card: ReactElement | null): Promise<void> {
  act(() => root.render(withQueryClient(card)));
  await advanceFakeTimers(1000);
}

test("with no ask waiting, the card starts no timer and reads no machines", async () => {
  await hold([]);
  await draw(null);
  const timersWithoutCard = vi.getTimerCount();

  await draw(createElement(MachineAskCard));

  expect(vi.getTimerCount()).toBe(timersWithoutCard);
  expect(machinesFollows).toBe(0);
});

test("a waiting ask is drawn with its machine's name, and lets go once it has closed", async () => {
  await hold([]);
  await draw(createElement(MachineAskCard));

  await hold([ASK]);
  expect(document.body.textContent).toContain("Run this command?");
  expect(document.body.textContent).toContain(MACHINE.name);
  expect(machinesFollows).toBe(1);

  const closing = Promise.withResolvers<void>();
  Object.defineProperty(Element.prototype, "getAnimations", {
    configurable: true,
    value: () => [{ finished: closing.promise, pending: false, playState: "running" }],
  });
  await hold([]);
  await advanceFakeTimers(1000);
  expect(document.body.textContent).toContain("Run this command?");

  Reflect.deleteProperty(Element.prototype, "getAnimations");
  closing.resolve();
  await advanceFakeTimers(1000);
  expect(document.body.textContent).not.toContain("Run this command?");
  expect(machinesFollows).toBe(0);
});
