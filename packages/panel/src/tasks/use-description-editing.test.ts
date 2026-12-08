// @vitest-environment jsdom

import assert from "node:assert/strict";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test, vi } from "vitest";
import { LiveReadSubscription } from "../live-reads.js";
import { fakeActPort, fakeAppBridge, heldUntilClosed } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import {
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { descriptionEditMutation } from "./description-edit-mutation.js";
import { type DescriptionEditing, useDescriptionEditing } from "./use-description-editing.js";

const TASK = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";
const ACCOUNT = { id: "user-reader", email: "dana@example.com", name: "Dana Reyes" };
const THEIRS = "Only owners invite.";
const DRAFT = { id: TASK, draft: "Invites expire.", base: "", current: THEIRS };

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
  await settleQueries();
}

async function openedOverDraft(settled: string[]) {
  fakeAppBridge({});
  testQueryClientNow().clear();
  fakeActPort({
    [ACT_KIND.POOL_ROWS_FOLLOW]: () => heldUntilClosed(() => undefined),
    [ACT_KIND.TASKS_DESCRIPTION_DRAFT_SETTLE]: ({ taskId }) => {
      settled.push(taskId);

      return Promise.resolve();
    },
  });
  writeAppState({
    ...signedInAs(ACCOUNT),
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.DESCRIPTION_DRAFT]: {
        [POOL_INDEX.WHOLE]: { [ACCOUNT.id]: { rows: [DRAFT] } },
      },
    },
  });

  let editing: DescriptionEditing | undefined;
  const edit = descriptionEditMutation(TASK, () => Promise.resolve({ saved: true }));

  const place = {
    reader: { members: undefined, readerId: ACCOUNT.id },
    sections: [],
    agents: undefined,
  };

  function Description() {
    editing = useDescriptionEditing(TASK, THEIRS, edit, place);

    return null;
  }

  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);
  await act(async () => {
    root.render(
      withQueryClient(
        createElement(
          Fragment,
          null,
          createElement(LiveReadSubscription),
          createElement(Description),
        ),
      ),
    );
  });
  await settle();

  return () => editing ?? assert.fail("the description read its editing");
}

test("a description draft kept on the device opens the description in the conflict state, and taking theirs sets it aside", async () => {
  const settled: string[] = [];
  const editing = await openedOverDraft(settled);

  assert.equal(editing().editor?.draft, DRAFT.draft);
  assert.notEqual(editing().conflict, undefined);

  act(() => editing().takeTheirs());
  await settle();

  assert.deepEqual(settled, [TASK]);
});
