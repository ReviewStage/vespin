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
import { type SidebarDrawn, useSidebarOpenSpan } from "./use-sidebar-open-span.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };

const WORKSPACE = "workspace-personal";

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

function Opening(drawn: SidebarDrawn): null {
  useSidebarOpenSpan(drawn);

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

async function draw(drawn: SidebarDrawn): Promise<void> {
  root ??= createRoot(globalThis.document.createElement("div"));
  await act(async () => {
    root?.render(withQueryClient(createElement(Opening, drawn)));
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

test.each([
  {
    first: "the list the device kept",
    kept: true,
    drawnBy: HELD_STANDING.KEPT,
    applied: true,
    attributes: {
      source: SURFACE_SOURCE.LOCAL,
      placeholder: SURFACE_PLACEHOLDER.NONE,
      switched: true,
    },
  },
  {
    first: "the service's answer, with nothing kept",
    kept: false,
    drawnBy: HELD_STANDING.LIVE,
    applied: false,
    attributes: {
      source: SURFACE_SOURCE.NETWORK,
      placeholder: SURFACE_PLACEHOLDER.SKELETON,
      switched: false,
    },
  },
])(
  "a sidebar first drawn from $first times its open once, saying where its rows came from",
  async ({ kept, drawnBy, applied, attributes }) => {
    const recorded = recording();
    writeAppState({
      ...signedInAs(ACCOUNT),
      syncApplied: applied ? [SYNC_FAMILY.TASKS.switch] : [],
    });
    const waiting: HeldStanding = HELD_STANDING.NEVER;
    await draw({ subject: WORKSPACE, shown: true, standing: waiting, kept, rows: 0 });
    await draw({ subject: WORKSPACE, shown: true, standing: drawnBy, kept, rows: 4 });
    await draw({ subject: WORKSPACE, shown: true, standing: HELD_STANDING.LIVE, kept, rows: 5 });

    assert.deepEqual(opened(recorded), [{ kind: SURFACE_KIND.SIDEBAR, ...attributes, rows: 4 }]);
  },
);

test("a sidebar whose list fails before anything draws times no open, though it is opened again", async () => {
  const recorded = recording();
  writeAppState(signedInAs(ACCOUNT));
  const failed = HELD_STANDING.NEVER_FAILED;
  await draw({
    subject: WORKSPACE,
    shown: true,
    standing: HELD_STANDING.NEVER,
    kept: false,
    rows: 0,
  });
  await draw({ subject: WORKSPACE, shown: true, standing: failed, kept: false, rows: 0 });
  await draw({ subject: WORKSPACE, shown: false, standing: failed, kept: false, rows: 0 });
  await draw({ subject: WORKSPACE, shown: true, standing: failed, kept: false, rows: 0 });
  await draw({
    subject: WORKSPACE,
    shown: true,
    standing: HELD_STANDING.LIVE,
    kept: false,
    rows: 3,
  });

  assert.deepEqual(recorded, []);
});

test("a list already drawn when the sidebar is first seen times no open, nor one later", async () => {
  const recorded = recording();
  writeAppState(signedInAs(ACCOUNT));
  const live = HELD_STANDING.LIVE;
  await draw({
    subject: WORKSPACE,
    shown: false,
    standing: HELD_STANDING.NEVER,
    kept: false,
    rows: 0,
  });
  await draw({ subject: WORKSPACE, shown: false, standing: live, kept: false, rows: 3 });
  await draw({ subject: WORKSPACE, shown: true, standing: live, kept: false, rows: 3 });
  await draw({ subject: WORKSPACE, shown: false, standing: live, kept: false, rows: 3 });
  await draw({ subject: WORKSPACE, shown: true, standing: live, kept: false, rows: 3 });

  assert.deepEqual(recorded, []);
});

test("a sidebar opened while its list still reads is timed from then, and again after a sign-out", async () => {
  const recorded = recording();
  writeAppState(signedInAs(ACCOUNT));
  const reading = HELD_STANDING.NEVER;
  const live = HELD_STANDING.LIVE;
  await draw({ subject: WORKSPACE, shown: false, standing: reading, kept: false, rows: 0 });
  await draw({ subject: WORKSPACE, shown: true, standing: reading, kept: false, rows: 0 });
  await draw({ subject: WORKSPACE, shown: true, standing: live, kept: false, rows: 3 });
  await draw({ subject: undefined, shown: true, standing: reading, kept: false, rows: 0 });
  await draw({ subject: WORKSPACE, shown: true, standing: reading, kept: false, rows: 0 });
  await draw({ subject: WORKSPACE, shown: true, standing: live, kept: false, rows: 2 });

  assert.deepEqual(
    opened(recorded).map(({ source, rows }) => ({ source, rows })),
    [
      { source: SURFACE_SOURCE.NETWORK, rows: 3 },
      { source: SURFACE_SOURCE.NETWORK, rows: 2 },
    ],
  );
});
