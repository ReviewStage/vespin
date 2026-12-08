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

const page = (
  userId: string,
  drawn: boolean,
  standing: HeldStanding = NEVER,
  rows = 0,
  missing = false,
): PersonDrawn => ({
  userId,
  shown: true,
  drawn,
  missing,
  standing,
  kept: false,
  rows,
});

test.each([
  {
    first: "rows already in memory",
    steps: [page(DANA, true, LIVE, 4)],
    attributes: { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.NONE },
  },
  {
    first: "the list the device kept",
    steps: [page(DANA, false), page(DANA, true, KEPT, 4)],
    attributes: { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.SKELETON },
  },
  {
    first: "the kept list while it is still laid",
    steps: [page(DANA, false), { ...page(DANA, true, NEVER, 4), kept: true }],
    attributes: { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.SKELETON },
  },
  {
    first: "rows in memory, and is shown again",
    steps: [page(DANA, true, LIVE, 4), { ...page(DANA, true, LIVE, 4), shown: false }],
    attributes: { source: SURFACE_SOURCE.LOCAL, placeholder: SURFACE_PLACEHOLDER.NONE },
  },
  {
    first: "the service's answer",
    steps: [page(DANA, false), page(DANA, true, LIVE, 4)],
    attributes: { source: SURFACE_SOURCE.NETWORK, placeholder: SURFACE_PLACEHOLDER.SKELETON },
  },
])(
  "a person page first drawn from $first times its open once, saying where its rows came from",
  async ({ steps, attributes }) => {
    const recorded = recording();
    writeAppState({ ...signedInAs(ACCOUNT), syncApplied: [SYNC_FAMILY.TASKS.switch] });

    for (const step of [...steps, page(DANA, true, LIVE, 5)]) await draw(step);

    assert.deepEqual(opened(recorded), [
      { kind: SURFACE_KIND.PERSON, ...attributes, switched: true, rows: 4 },
    ]);
  },
);

test.each([
  {
    when: "its list fails before it draws",
    steps: [
      page(DANA, false),
      page(DANA, false, HELD_STANDING.NEVER_FAILED),
      page(DANA, true, LIVE, 3),
    ],
  },
  {
    when: "its list fails as its rows draw",
    steps: [page(DANA, false), page(DANA, true, HELD_STANDING.NEVER_FAILED, 3)],
  },
  {
    when: "its person cannot be read",
    steps: [page(DANA, false), page(DANA, false, LIVE, 0, true), page(DANA, true, LIVE, 3)],
  },
  {
    when: "it is never on screen",
    steps: [
      { ...page(DANA, false), shown: false },
      { ...page(DANA, true, LIVE, 3), shown: false },
    ],
  },
])("a person page times no open when $when", async ({ steps }) => {
  const recorded = recording();
  writeAppState(signedInAs(ACCOUNT));

  for (const step of steps) await draw(step);

  assert.deepEqual(recorded, []);
});

test("a person page opened for another person times that open too", async () => {
  const recorded = recording();
  writeAppState(signedInAs(ACCOUNT));
  await draw(page(DANA, true, LIVE, 3));
  await draw(page(RIO, false, LIVE));
  await draw(page(RIO, true, LIVE, 2));

  assert.deepEqual(
    opened(recorded).map(({ source, rows }) => ({ source, rows })),
    [
      { source: SURFACE_SOURCE.LOCAL, rows: 3 },
      { source: SURFACE_SOURCE.NETWORK, rows: 2 },
    ],
  );
});
