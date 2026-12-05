import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { TaskSummary } from "@repo/features/task-wire";
import { Context } from "effect";
import { type AppStateSnapshot, withAppStateDelivery } from "../app-state.js";
import { AppStateStore, initialAppState } from "../client/app-state-store.js";
import { PUSH, type PushEvent } from "../contract/index.js";
import { runModeFor } from "../run-mode.js";
import { WindowPushes } from "./push-procedures.js";

const RUN = {
  launch: { profile: "idle", captureMode: false, fixtureMode: false },
  runMode: runModeFor({ capture: false, fixture: false }),
  appVersion: "1.2.3",
  packaged: true,
  platform: "darwin",
} as const;

const WINDOW = "window";

function task(id: string, name: string): TaskSummary {
  return {
    id,
    workspaceId: "1b4e28ba-2fa1-41d2-883f-0016d3cca427",
    name,
    createdAt: 1,
    updatedAt: 1,
    repository: null,
  };
}

const FIRST = task("5eed0001-0000-4000-8000-000000000001", "First");
const SECOND = task("5eed0001-0000-4000-8000-000000000002", "Second");

function documentOf(app: AppStateStore): AppStateSnapshot {
  return { ...app.snapshot(), window: { fullScreen: false } };
}

function publish(pushes: WindowPushes<string>, app: AppStateStore): void {
  pushes.pushState(WINDOW, documentOf(app), app.taskList());
}

it("a window's first push after its whole read carries what moved since, and only that", async () => {
  const app = new AppStateStore(initialAppState(RUN, true, []), Context.empty());
  app.update({}, { tasks: [FIRST] });
  const pushes = new WindowPushes<string>();
  const stream = pushes.stream(WINDOW, undefined);
  publish(pushes, app);
  app.update({ network: { online: false, reachable: false } });
  publish(pushes, app);

  const read = documentOf(app);
  const readList = app.taskList();
  pushes.readWhole(WINDOW, read, readList);

  app.update(
    { voiceCall: null, network: { online: true, reachable: false } },
    {
      tasks: [FIRST, SECOND],
    },
  );
  publish(pushes, app);

  const pushed = await stream.next();
  assert.equal(pushed.done, false);
  const event: PushEvent = pushed.value;
  assert.equal(event.push, PUSH.APP_STATE);

  if (event.push !== PUSH.APP_STATE) return;
  const delivery = event.payload;
  assert.deepEqual(Object.keys(delivery.entries), ["network"]);
  assert.equal(delivery.taskList?.whole, undefined);
  assert.deepEqual(withAppStateDelivery(read, delivery), documentOf(app));

  const listMoved = delivery.taskList?.moved?.flatMap((move) => ("rows" in move ? move.rows : []));
  assert.deepEqual(listMoved, [SECOND]);
});

it("a window's read leaves an earlier stream of the same window to push the whole", async () => {
  const app = new AppStateStore(initialAppState(RUN, true, []), Context.empty());
  const pushes = new WindowPushes<string>();
  const earlier = pushes.stream(WINDOW, undefined);
  pushes.stream(WINDOW, undefined);
  pushes.readWhole(WINDOW, documentOf(app), app.taskList());

  app.update({ network: { online: false, reachable: false } });
  publish(pushes, app);

  const pushed = await earlier.next();
  assert.equal(pushed.done, false);
  const event: PushEvent = pushed.value;

  if (event.push !== PUSH.APP_STATE) return assert.fail("an app state push");
  assert.deepEqual({ ...event.payload.entries, version: event.payload.version }, documentOf(app));
});
