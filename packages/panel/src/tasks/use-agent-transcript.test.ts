// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_STATUS, type AgentTranscriptMessage } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { type AppHostRead, OWN_TRANSCRIPT } from "@repo/host/app-state";
import { POOL_ACT_KIND } from "@repo/host/contract";
import { POOL_INDEX, POOL_KIND, type PoolKindRows } from "@repo/host/pool-rows";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import {
  installPanelSpanRecorder,
  PANEL_SPAN,
  PANEL_SPAN_ATTRIBUTE,
  type PanelSpan,
  TRANSCRIPT_PATH,
  TRANSCRIPT_PATH_ATTRIBUTE,
} from "../panel-spans.js";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { type AgentTranscriptControl, useAgentTranscript } from "./use-agent-transcript.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const AGENT_ID = "3f6b2c1a-8d4e-4a7b-9c2d-1e5f6a7b8c9d";

const TRANSCRIPT = { kind: "agent", agentId: AGENT_ID } as const;

const WORKER_CALL = "call-8";

const FOLLOWED = "followed";

const KEPT = "kept";

let root: Root | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.restoreAllMocks();
});

function said(id: string): AgentTranscriptMessage & { readonly seq: number } {
  return { id, seq: 1, role: "assistant", parts: [{ type: "text", text: id }] };
}

type KeptTurns = AppHostRead<readonly PoolKindRows[typeof POOL_KIND.TURN][]>;

const KEPT_ROWS: KeptTurns = { rows: [{ ...said(KEPT), agentId: AGENT_ID, call: OWN_TRANSCRIPT }] };

const KEPT_TITLE = "Kept title";

const KEPT_HEAD: PoolKindRows[typeof POOL_KIND.TRANSCRIPT_HEAD] = {
  id: AGENT_ID,
  head: { status: AGENT_STATUS.COMPLETED, title: KEPT_TITLE },
};

const FOLLOWED_TITLE = "Followed title";

function mountTranscript(
  applied: boolean,
  keptTurns: KeptTurns | null = KEPT_ROWS,
  keptHead: PoolKindRows[typeof POOL_KIND.TRANSCRIPT_HEAD] | null = KEPT_HEAD,
  callId?: string,
  followed: readonly AgentTranscriptMessage[] = [said(FOLLOWED)],
) {
  const call = callId ?? OWN_TRANSCRIPT;

  const document = stateWith(
    { [SYNC_FAMILY.TRANSCRIPTS.switch]: true },
    {
      syncApplied: applied ? [SYNC_FAMILY.TRANSCRIPTS.switch] : [],
      [LIVE_READ.TRANSCRIPT]: {
        [AGENT_ID]: {
          [call]: {
            rows: {
              messages: followed,
              pages: 1,
              word: { status: AGENT_STATUS.RUNNING, title: FOLLOWED_TITLE, caughtUp: true },
            },
          },
        },
      },
      [LIVE_READ.POOL_TURNS]: keptTurns === null ? {} : { [AGENT_ID]: { [call]: keptTurns } },
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.TRANSCRIPT_HEAD]: {
          [POOL_INDEX.AGENT]: { [AGENT_ID]: { rows: keptHead === null ? [] : [keptHead] } },
        },
      },
    },
  );

  fakeAppBridge({
    requestAppState: () => Promise.resolve(structuredClone(document)),
    onAppState: () => () => undefined,
  });

  const retried: unknown[] = [];

  fakeActPort({
    [POOL_ACT_KIND.POOL_TURNS_RETRY]: (key) => {
      retried.push(key);

      return Promise.resolve();
    },
  });

  let control: AgentTranscriptControl | undefined;

  function Transcript({ shown }: { readonly shown: boolean }) {
    control = useAgentTranscript({
      transcript: callId === undefined ? TRANSCRIPT : { ...TRANSCRIPT, callId },
      shown,
    });

    return createElement(
      "ol",
      null,
      control.messages.map((message) => createElement("li", { key: message.id }, message.id)),
    );
  }

  const list = window.document.createElement("div");
  root = createRoot(list);

  const show = (shown: boolean) =>
    act(() => root?.render(withQueryClient(createElement(Transcript, { shown }))));

  show(true);

  return { list, retried, control: () => control, show };
}

function textsIn(list: HTMLElement): readonly string[] {
  return [...list.querySelectorAll("li")].map((row) => row.textContent ?? "");
}

test.each([
  { applied: true, callId: undefined, drawn: KEPT },
  { applied: false, callId: undefined, drawn: FOLLOWED },
  { applied: true, callId: WORKER_CALL, drawn: KEPT },
  { applied: false, callId: WORKER_CALL, drawn: FOLLOWED },
])(
  "a transcript, an agent's own or a worker's, draws its turns kept on the device only once the host applied sync-transcripts, whatever the preference (applied: $applied, call: $callId)",
  async ({ applied, callId, drawn }) => {
    const { list } = mountTranscript(applied, KEPT_ROWS, KEPT_HEAD, callId);

    await vi.waitFor(() => assert.deepEqual(textsIn(list), [drawn]));
  },
);

test.each([
  { applied: false, path: TRANSCRIPT_PATH.HELD },
  { applied: true, path: TRANSCRIPT_PATH.SYNC },
])(
  "a shown transcript says once how long it took to catch up, and which path drew it, whether its turns are kept on the device or read (path: $path)",
  async ({ applied, path }) => {
    const spans: PanelSpan[] = [];
    const uninstall = installPanelSpanRecorder((span) => spans.push(span));

    try {
      mountTranscript(applied);
      await vi.waitFor(() =>
        assert.ok(spans.some((span) => span.name === PANEL_SPAN.TRANSCRIPT_CAUGHT_UP)),
      );
    } finally {
      uninstall();
    }

    const caughtUp = spans.filter((span) => span.name === PANEL_SPAN.TRANSCRIPT_CAUGHT_UP);
    assert.equal(caughtUp.length, 1);
    assert.equal(caughtUp[0]?.attributes()[TRANSCRIPT_PATH_ATTRIBUTE], path);
    assert.equal(caughtUp[0]?.attributes()[PANEL_SPAN_ATTRIBUTE.MESSAGE_COUNT], 1);
  },
);

test("a transcript drawn from kept turns counts no page read until its kept turns are", async () => {
  const { control } = mountTranscript(true, null);

  await vi.waitFor(() => assert.equal(control()?.pageStatus, AGENT_STATUS.COMPLETED));
  assert.equal(control()?.pages, 0);
  assert.equal(control()?.caughtUp, false);
});

test("a transcript drawn from kept turns draws its agent's facts from the head kept on the device", async () => {
  const { control } = mountTranscript(true);

  await vi.waitFor(() => assert.equal(control()?.pageTitle, KEPT_TITLE));
  assert.equal(control()?.pageStatus, AGENT_STATUS.COMPLETED);
  assert.equal(control()?.caughtUp, true);
});

test("a transcript drawn from kept turns with no head kept yet draws the followed agent's facts", async () => {
  const { control } = mountTranscript(true, null, null);

  await vi.waitFor(() => assert.equal(control()?.pageTitle, FOLLOWED_TITLE));
  assert.equal(control()?.caughtUp, false);
});

test("Retry on a transcript whose kept turns failed to read reads them again", async () => {
  const { control, retried } = mountTranscript(true, { failed: true });

  await vi.waitFor(() => assert.equal(control()?.failed, true));
  act(() => control()?.onRetry());

  await vi.waitFor(() => assert.deepEqual(retried, [{ agentId: AGENT_ID }]));
});

test("a running agent whose transcript read answered with no messages yet never draws as starting, shown or not", async () => {
  const { control, show } = mountTranscript(false, null, null, undefined, []);

  await vi.waitFor(() => assert.equal(control()?.pageStatus, AGENT_STATUS.RUNNING));
  assert.equal(control()?.reading, true);
  show(false);
  assert.equal(control()?.reading, true);
});
