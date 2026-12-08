// @vitest-environment jsdom

import assert from "node:assert/strict";
import {
  SURFACE_KIND,
  SURFACE_OPEN_ATTRIBUTE,
  SURFACE_PLACEHOLDER,
  SURFACE_PLATFORM,
  SURFACE_SOURCE,
} from "@repo/features/surface-open";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { HELD_STANDING, type HeldStanding } from "@repo/host/held-read";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import type { PanelSpan } from "../panel-spans.js";
import { installSurfaceOpenRecorder } from "../surface-open-span.js";
import { signedInAs } from "../testing/app-state.js";
import { testQueryClientNow, withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { type PersonDrawn, usePersonOpenSpan } from "./use-person-open-span.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };

const NEVER = HELD_STANDING.NEVER;

const KEPT = HELD_STANDING.KEPT;

const LIVE = HELD_STANDING.LIVE;

let root: Root | undefined;

let uninstall: (() => void) | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  uninstall?.();
  uninstall = undefined;
  testQueryClientNow().clear();
  vi.restoreAllMocks();
});

function Opening(person: PersonDrawn): null {
  usePersonOpenSpan(person);

  return null;
}

function recording(): PanelSpan[] {
  const recorded: PanelSpan[] = [];
  uninstall = installSurfaceOpenRecorder((span) => recorded.push(span), SURFACE_PLATFORM.DESKTOP);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    frame(performance.now());

    return 0;
  });

  return recorded;
}

async function draw(person: PersonDrawn): Promise<void> {
  root ??= createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(withQueryClient(createElement(Opening, person)));
  });
}

function opened(recorded: readonly PanelSpan[]) {
  return recorded.map((span) => {
    const each = span.attributes();

    return {
      kind: each?.[SURFACE_OPEN_ATTRIBUTE.KIND],
      source: each?.[SURFACE_OPEN_ATTRIBUTE.SOURCE],
      placeholder: each?.[SURFACE_OPEN_ATTRIBUTE.PLACEHOLDER],
      switched: each?.[SURFACE_OPEN_ATTRIBUTE.SWITCH],
      rows: each?.[SURFACE_OPEN_ATTRIBUTE.ROWS],
    };
  });
}

const DANA = "user-dana";

const RIO = "user-rio";

const page = (userId: string, standing: HeldStanding = NEVER, rows = 0): PersonDrawn => ({
  userId,
  workspaceId: "workspace-personal",
  shown: true,
  named: true,
  listed: rows > 0,
  missing: false,
  listFailed: false,
  standing,
  kept: false,
  rows,
});

test.each([
  {
    first: "rows already in memory",
    steps: [page(DANA, LIVE, 4)],
    attributes: { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.NONE },
  },
  {
    first: "rows in memory, and is shown again",
    steps: [page(DANA, LIVE, 4), { ...page(DANA, LIVE, 4), shown: false }],
    attributes: { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.NONE },
  },
  {
    first: "the list the device kept",
    steps: [page(DANA), page(DANA, KEPT, 4)],
    attributes: { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.SKELETON },
  },
  {
    first: "the kept list while it is still laid",
    steps: [page(DANA), { ...page(DANA), kept: true }, { ...page(DANA, NEVER, 4), kept: true }],
    attributes: { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.SKELETON },
  },
  {
    first: "the kept list it was laying when its read failed",
    steps: [
      page(DANA),
      { ...page(DANA, HELD_STANDING.NEVER_FAILED, 4), kept: true, listFailed: true },
    ],
    attributes: { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.SKELETON },
  },
  {
    first: "rows held for other reads when it opens",
    steps: [page(DANA, NEVER, 4)],
    attributes: { source: SURFACE_SOURCE.MIXED, placeholder: SURFACE_PLACEHOLDER.NONE },
  },
  {
    first: "rows held for other reads while its list still reads",
    steps: [page(DANA), page(DANA, NEVER, 4)],
    attributes: { source: SURFACE_SOURCE.MIXED, placeholder: SURFACE_PLACEHOLDER.SKELETON },
  },
  {
    first: "the kept list over a failed read, once its person is named",
    steps: [
      page(DANA),
      { ...page(DANA, KEPT, 3), listFailed: true, named: false },
      { ...page(DANA, KEPT, 4), listFailed: true },
    ],
    attributes: { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.SKELETON },
  },
  {
    first: "the kept list over a failed read",
    steps: [page(DANA), { ...page(DANA, KEPT, 4), listFailed: true }],
    attributes: { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.SKELETON },
  },
  {
    first: "the service's answer that they have no tasks",
    steps: [page(DANA), { ...page(DANA, LIVE), listed: true }],
    attributes: { source: SURFACE_SOURCE.NETWORK, placeholder: SURFACE_PLACEHOLDER.SKELETON },
    rows: 0,
  },
  {
    first: "the service's answer",
    steps: [page(DANA), page(DANA, LIVE, 4)],
    attributes: { source: SURFACE_SOURCE.NETWORK, placeholder: SURFACE_PLACEHOLDER.SKELETON },
  },
])(
  "a person page first drawn from $first times its open once, saying where its rows came from",
  async ({ steps, attributes, rows = 4 }) => {
    const recorded = recording();
    writeAppState({ ...signedInAs(ACCOUNT), syncApplied: [SYNC_FAMILY.TASKS.switch] });

    for (const step of [...steps, page(DANA, LIVE, 5)]) await draw(step);

    assert.deepEqual(opened(recorded), [
      { kind: SURFACE_KIND.PERSON, ...attributes, switched: true, rows },
    ]);
  },
);

test.each([
  {
    when: "its list fails before it draws",
    steps: [
      page(DANA),
      { ...page(DANA, HELD_STANDING.NEVER_FAILED), listFailed: true },
      page(DANA, LIVE, 3),
    ],
  },
  {
    when: "its list fails as rows held for other reads draw",
    steps: [page(DANA), { ...page(DANA, HELD_STANDING.NEVER_FAILED, 3), listFailed: true }],
  },
  {
    when: "its person cannot be read",
    steps: [
      { ...page(DANA), named: false },
      { ...page(DANA, LIVE), named: false, missing: true },
      page(DANA, LIVE, 3),
    ],
  },
  {
    when: "it is never on screen",
    steps: [
      { ...page(DANA), shown: false },
      { ...page(DANA, LIVE, 3), shown: false },
    ],
  },
])("a person page times no open when $when", async ({ steps }) => {
  const recorded = recording();
  writeAppState(signedInAs(ACCOUNT));

  for (const step of steps) await draw(step);

  assert.deepEqual(recorded, []);
});

test("a person page opened for another person, or the same person in another workspace, times that open too", async () => {
  const recorded = recording();
  writeAppState(signedInAs(ACCOUNT));
  await draw(page(DANA, LIVE, 3));
  await draw({ ...page(RIO, LIVE), named: false });
  await draw(page(RIO, LIVE, 2));
  await draw({ ...page(RIO, NEVER), workspaceId: "workspace-team" });
  await draw({ ...page(RIO, LIVE, 1), workspaceId: "workspace-team" });

  assert.deepEqual(
    opened(recorded).map(({ source, rows }) => ({ source, rows })),
    [
      { source: SURFACE_SOURCE.LOCAL, rows: 3 },
      { source: SURFACE_SOURCE.NETWORK, rows: 2 },
      { source: SURFACE_SOURCE.NETWORK, rows: 1 },
    ],
  );
});
