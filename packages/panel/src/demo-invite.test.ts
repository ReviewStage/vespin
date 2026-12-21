// @vitest-environment jsdom

import { FEEDBACK_KIND } from "@repo/features/feedback";
import { ACT_KIND } from "@repo/host/acts";
import { RUN_PROFILE } from "@repo/host/app-state";
import { PUBLIC_DEMO_RUN } from "@repo/host/fixture-stage";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { sendAct } from "./act.js";
import { DemoInvite, useStagedSkip } from "./demo-invite.js";
import { loadTasksFixture } from "./tasks/tasks-fixture-loader.js";
import { handState, stateWith } from "./testing/app-state.js";
import { settleQueries, withQueryClient } from "./testing/copy-feedback.js";

const INVITE = "Download Vespin to get started";

const roots: Root[] = [];

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
});

async function mountIn(run: {
  readonly profile: string;
  readonly fixtureStage?: string;
}): Promise<() => boolean> {
  await loadTasksFixture();
  handState({}, { run: { ...stateWith({}, {}).run, fixtureMode: true, ...run } });
  let skip: (() => boolean) | undefined;

  function Probe() {
    skip = useStagedSkip();

    return createElement(DemoInvite);
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  act(() => root.render(withQueryClient(createElement(Probe))));
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();

  return () => {
    let skipped = false;
    act(() => {
      skipped = skip?.() ?? false;
    });

    return skipped;
  };
}

test("a staged fixture outside the demo skips the write without inviting anyone", async () => {
  const skip = await mountIn({ profile: RUN_PROFILE.TASKS });

  expect(skip()).toBe(true);
});

test("a staged write in the demo is skipped and opens the invite to download Vespin", async () => {
  const skip = await mountIn(PUBLIC_DEMO_RUN);

  expect(document.body.textContent).not.toContain(INVITE);
  expect(skip()).toBe(true);
  expect(document.body.textContent).toContain(INVITE);
});

test("feedback sent in the demo is refused with the sign-in words", async () => {
  await mountIn(PUBLIC_DEMO_RUN);

  const result = await sendAct(ACT_KIND.FEEDBACK_SEND, {
    submission: { kind: FEEDBACK_KIND.FEEDBACK, message: "Nice demo", images: [] },
  });

  expect(result).toEqual({
    delivered: false,
    reason: "The demo can't send feedback. Sign in to send it to us.",
  });
});
