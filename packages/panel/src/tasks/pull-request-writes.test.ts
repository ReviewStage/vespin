// @vitest-environment jsdom

import { PULL_REQUEST_ACTION, REVIEW_EVENT } from "@repo/features/pull-request-write-wire";
import { RUN_PROFILE } from "@repo/host/app-state";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { DemoInvite } from "../demo-invite.js";
import { DEMO_ACT_WORDS } from "../demo-run.js";
import { handState, stateWith } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { PullRequestSourceProvider, usePullRequestSourceOf } from "./pull-request-source.js";
import {
  type PullRequestWrites,
  usePullRequestWrites,
  type WriteOutcome,
} from "./pull-request-writes.js";
import { loadTasksFixture } from "./tasks-fixture-loader.js";

const INVITE = "Download Vespin to get started";

const PULL_REQUEST = { workspaceId: "workspace-personal", repository: "daniel/relay", number: 128 };

const roots: Root[] = [];

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
}

async function mountDemoWrites(): Promise<() => PullRequestWrites | undefined> {
  await loadTasksFixture();
  handState(
    {},
    { run: { ...stateWith({}, {}).run, fixtureMode: true, profile: RUN_PROFILE.DEMO } },
  );
  let writes: PullRequestWrites | undefined;

  function Writes() {
    writes = usePullRequestWrites(() => undefined);

    return null;
  }

  function Probe() {
    const source = usePullRequestSourceOf(PULL_REQUEST, { taskId: null }, undefined);

    return createElement(
      PullRequestSourceProvider,
      { value: source },
      createElement(Writes),
      createElement(DemoInvite),
    );
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(Probe))));
  await settle();

  return () => writes;
}

test("a review the demo refuses opens the invite and says the demo can't do it, never that GitHub was unreachable", async () => {
  const writes = await mountDemoWrites();
  let outcome: WriteOutcome | undefined;

  await act(async () => {
    outcome = await writes()?.write({
      action: PULL_REQUEST_ACTION.SUBMIT_REVIEW,
      event: REVIEW_EVENT.APPROVE,
      body: "",
    });
  });
  await settle();

  expect(outcome).toMatchObject({ done: false, words: DEMO_ACT_WORDS });
  expect(document.body.textContent).toContain(INVITE);
});
