import {
  SURFACE_FAMILY,
  SURFACE_KIND,
  SURFACE_OPEN_ATTRIBUTE,
  type SurfaceOpenAttributes,
} from "@repo/features/surface-open";
import { SYNC_FAMILY, type SyncSwitch } from "@repo/features/sync-families";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement, useEffect } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vitest";
import { appStateQuery } from "./host/app-state-query.js";
import { type RecordSurfaceOpen, useSurfaceOpenSpan } from "./surface-open-span.js";

const TIMED = {
  family: SURFACE_FAMILY.TRANSCRIPTS,
  kind: SURFACE_KIND.TRANSCRIPT,
  sync: SYNC_FAMILY.TRANSCRIPTS.switch,
} as const;

const HELD = { heldSome: true, heldNewest: true } as const;

const DRAW = { newest: true, rows: 3 } as const;

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each<{ readonly applied: readonly SyncSwitch[]; readonly switched: boolean }>([
  { applied: [SYNC_FAMILY.TRANSCRIPTS.switch], switched: true },
  { applied: [SYNC_FAMILY.TASKS.switch], switched: false },
])(
  "an open records whether the host applied its surface's own sync switch (applied: $applied)",
  async ({ applied, switched }) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
      frame(performance.now());

      return 0;
    });
    const recorded: SurfaceOpenAttributes[] = [];

    const record: RecordSurfaceOpen = (_startedAt, _endedAt, attributes) => {
      recorded.push(attributes);
    };

    const client = new QueryClient();

    // SAFETY: the hook reads only the applied switches of the document.
    client.setQueryData(appStateQuery.queryKey, { syncApplied: applied } as AppStateSnapshot);

    function Surface() {
      const drawn = useSurfaceOpenSpan("agent-1", HELD, TIMED, DRAW, record);
      useEffect(drawn, [drawn]);

      return null;
    }

    await act(async () => {
      create(createElement(QueryClientProvider, { client }, createElement(Surface)));
    });

    expect(recorded.map((open) => open[SURFACE_OPEN_ATTRIBUTE.SWITCH])).toEqual([switched]);
  },
);
