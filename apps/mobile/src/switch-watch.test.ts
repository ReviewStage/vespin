import { ACCOUNT_STATUS, type AccountSnapshot } from "@repo/credentials/snapshot";
import {
  PRODUCT_READ_STATE,
  PRODUCT_SURFACE_EVENT,
  productEventFromWire,
} from "@repo/features/analytics";
import { SWITCH_CAP_MS, type SwitchEnd, switchWatch } from "@repo/features/switch-watch";
import type { AppStateBridgeReads } from "@repo/host/app-state-reads";
import { QueryClient } from "@tanstack/react-query";
import { AppState, type AppStateStatus } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { followAppStateInto } from "./host/use-app-state.js";
import { onBackground, switches } from "./switch-watch.js";
import { testAppState } from "./testing/host-data.js";

const ACME = "acme-rockets";

const GLOBEX = "globex-labs";

const INITECH = "initech";

const DANA = "dana@example.com";

const SAM = "sam@example.com";

const { ANSWERED, FAILED, KEPT, OUT } = PRODUCT_READ_STATE;

let ends: SwitchEnd[] = [];
let frames: (() => void)[] = [];
let appStateHeard: ((state: AppStateStatus) => void) | undefined;

const heard = (ended: SwitchEnd) => ends.push(ended);

const drawFrame = () => {
  for (const frame of frames.splice(0)) frame();
};

const outcomes = () =>
  ends.map(({ properties }) => [
    properties.switch_kind,
    properties.switch_outcome,
    properties.switch_ms,
  ]);

beforeEach(() => {
  ends = [];
  frames = [];
  vi.useFakeTimers({ toFake: ["performance", "Date", "setTimeout", "clearTimeout"] });
  vi.stubGlobal("requestAnimationFrame", (frame: () => void) => frames.push(frame));
  vi.spyOn(AppState, "addEventListener").mockImplementation((_event, listener) => {
    appStateHeard = listener;

    return { remove: () => (appStateHeard = undefined) };
  });
});

afterEach(() => {
  const naming = [ACME, GLOBEX, INITECH, DANA, SAM];

  for (const ended of ends) {
    for (const name of naming) expect(JSON.stringify(ended)).not.toContain(name);

    const event = {
      name: PRODUCT_SURFACE_EVENT.SWITCH_END,
      at: ended.endedAt,
      properties: { ...ended.properties, app_build: "80" },
    };

    expect(productEventFromWire(event)).toEqual(event);
  }

  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function onAcme() {
  const watch = switchWatch(onBackground);
  const stop = watch.watch(heard);
  watch.accountHeard(DANA);
  watch.drawn({ workspaceId: ACME, reads: [ANSWERED, KEPT] });

  return { ...watch, stop };
}

it("ends a workspace switch once, on the frame after the picked workspace is drawn", () => {
  const { workspacePressed, drawn } = onAcme();
  workspacePressed(GLOBEX);
  drawn({ workspaceId: ACME, reads: [ANSWERED] });
  drawFrame();
  expect(ends).toEqual([]);

  vi.advanceTimersByTime(250);
  drawn({ workspaceId: GLOBEX, reads: [ANSWERED, KEPT] });
  vi.advanceTimersByTime(70);
  drawFrame();
  drawn({ workspaceId: GLOBEX, reads: [ANSWERED] });
  drawFrame();

  expect(outcomes()).toEqual([["workspace", "ok", 300]]);
  expect(ends[0]).toMatchObject({ startedAt: Date.now() - 320, endedAt: Date.now() });
});

it("counts no switch for the workspace already drawn, the launch's account, or a watch that ended", () => {
  const { workspacePressed, accountHeard, stop } = onAcme();
  workspacePressed(ACME);
  accountHeard(DANA);
  stop();
  workspacePressed(GLOBEX);
  accountHeard(SAM);
  expect(ends).toEqual([]);
});

it("cancels the switch a later press, the background, or an unmount cuts short", () => {
  const { workspacePressed, drawn, stop } = onAcme();
  workspacePressed(GLOBEX);
  drawn({ workspaceId: GLOBEX, reads: [ANSWERED] });
  workspacePressed(INITECH);
  drawFrame();
  expect(outcomes()).toEqual([["workspace", "canceled", 0]]);

  appStateHeard?.("inactive");
  expect(ends).toHaveLength(1);
  appStateHeard?.("background");
  expect(ends).toHaveLength(2);

  workspacePressed(ACME);
  stop();
  expect(outcomes().slice(1)).toEqual([
    ["workspace", "canceled", 0],
    ["workspace", "canceled", 0],
  ]);
  expect(appStateHeard).toBeUndefined();
});

it("fails a switch whose reads failed, and one never drawn by the cap", () => {
  const { workspacePressed, drawn } = onAcme();
  workspacePressed(GLOBEX);
  drawn({ workspaceId: GLOBEX, reads: [OUT, FAILED] });
  drawFrame();
  expect(ends).toEqual([]);

  vi.advanceTimersByTime(500);
  drawn({ workspaceId: GLOBEX, reads: [ANSWERED, FAILED] });
  drawFrame();

  workspacePressed(INITECH);
  vi.advanceTimersByTime(SWITCH_CAP_MS);
  expect(outcomes()).toEqual([
    ["workspace", "failed", 500],
    ["workspace", "failed", 5000],
  ]);
});

it("times an account switch from the next account's sign-in, as the host's document tells it", async () => {
  const signedInAs = (email: string): AccountSnapshot => ({
    status: ACCOUNT_STATUS.SIGNED_IN,
    id: email,
    email,
    provider: "github",
  });

  let deliver: Parameters<AppStateBridgeReads["onAppState"]>[0] = () => undefined;

  const following = followAppStateInto(
    {
      requestAppState: () => Promise.resolve(testAppState({ account: signedInAs(DANA) })),
      onAppState: (listener) => {
        deliver = listener;

        return () => undefined;
      },
    },
    new QueryClient(),
  );

  const stop = switches.watch(heard);
  await following.written;
  switches.drawn({ workspaceId: ACME, reads: [ANSWERED] });
  switches.workspacePressed(GLOBEX);

  deliver({ version: 2, entries: { account: testAppState().account } });
  expect(outcomes()).toEqual([["workspace", "canceled", 0]]);

  vi.advanceTimersByTime(60_000);
  deliver({ version: 3, entries: { account: signedInAs(SAM) } });
  switches.drawn({ workspaceId: undefined, reads: [OUT] });
  vi.advanceTimersByTime(900);
  switches.drawn({ workspaceId: INITECH, reads: [ANSWERED] });
  drawFrame();

  expect(outcomes().slice(1)).toEqual([["account", "ok", 800]]);
  stop();
  following.stop();
  vi.advanceTimersByTime(0);
});
