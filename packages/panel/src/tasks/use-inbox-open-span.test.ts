// @vitest-environment jsdom

import assert from "node:assert/strict";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  SURFACE_OPEN_ATTRIBUTE,
  SURFACE_PLACEHOLDER,
  SURFACE_PLATFORM,
  SURFACE_SOURCE,
} from "@repo/features/surface-open";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import type { PanelSpan } from "../panel-spans.js";
import { installSurfaceOpenRecorder } from "../surface-open-span.js";
import { signedInAs } from "../testing/app-state.js";
import { testQueryClientNow, withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { useInboxOpenSpan } from "./use-inbox-open-span.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };

const NO_ROWS = { [INBOX_SCOPE_KIND.TASK]: {} };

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

function Opening(drawn: Parameters<typeof useInboxOpenSpan>[0]): null {
  useInboxOpenSpan(drawn);

  return null;
}

test.each([
  {
    keeping: "kept on the device",
    stored: true,
    attributes: {
      source: SURFACE_SOURCE.LOCAL,
      placeholder: SURFACE_PLACEHOLDER.SKELETON,
      switched: true,
    },
  },
  {
    keeping: "read whole from the service",
    stored: false,
    attributes: {
      source: SURFACE_SOURCE.NETWORK,
      placeholder: SURFACE_PLACEHOLDER.SKELETON,
      switched: false,
    },
  },
])(
  "an Inbox opened empty and $keeping times its open once its rows land, saying where they came from and that a skeleton stood first",
  async ({ stored, attributes }) => {
    const recorded: PanelSpan[] = [];
    uninstall = installSurfaceOpenRecorder((span) => recorded.push(span), SURFACE_PLATFORM.WEB);
    vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
      frame(performance.now());

      return 0;
    });

    writeAppState({
      ...signedInAs(ACCOUNT),
      [LIVE_READ.INBOX_ITEMS]: stored ? { rows: NO_ROWS, stored: true } : { rows: NO_ROWS },
    });

    const drawn = { shown: true, subject: ACCOUNT.id };
    root = createRoot(globalThis.document.createElement("div"));
    await act(async () => {
      root?.render(withQueryClient(createElement(Opening, { ...drawn, landed: false, rows: 0 })));
    });
    await act(async () => {
      root?.render(withQueryClient(createElement(Opening, { ...drawn, landed: true, rows: 3 })));
    });

    const told = recorded.map((span) => span.attributes());

    assert.deepEqual(
      told.map((each) => ({
        source: each?.[SURFACE_OPEN_ATTRIBUTE.SOURCE],
        placeholder: each?.[SURFACE_OPEN_ATTRIBUTE.PLACEHOLDER],
        switched: each?.[SURFACE_OPEN_ATTRIBUTE.SWITCH],
        rows: each?.[SURFACE_OPEN_ATTRIBUTE.ROWS],
      })),
      [{ ...attributes, rows: 3 }],
    );
  },
);
