// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_STATUS, type AgentTranscriptMessage } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { SYNC_FAMILY } from "@repo/features/sync-families";
import { OWN_TRANSCRIPT } from "@repo/host/app-state";
import { POOL_INDEX, POOL_KIND } from "@repo/host/pool-rows";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, test, vi } from "vitest";
import { fakeAppBridge } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { useAgentTranscript } from "./use-agent-transcript.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const AGENT_ID = "3f6b2c1a-8d4e-4a7b-9c2d-1e5f6a7b8c9d";

const TRANSCRIPT = { kind: "agent", agentId: AGENT_ID } as const;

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

function mountTranscript(applied: boolean) {
  const document = stateWith(
    { [SYNC_FAMILY.TRANSCRIPTS.switch]: true },
    {
      syncApplied: applied ? [SYNC_FAMILY.TRANSCRIPTS.switch] : [],
      [LIVE_READ.TRANSCRIPT]: {
        [AGENT_ID]: {
          [OWN_TRANSCRIPT]: {
            rows: {
              messages: [said(FOLLOWED)],
              pages: 1,
              word: { status: AGENT_STATUS.RUNNING, title: null, caughtUp: true },
            },
          },
        },
      },
      [LIVE_READ.POOL_ROWS]: {
        [POOL_KIND.TURN]: {
          [POOL_INDEX.AGENT]: {
            [AGENT_ID]: {
              rows: [{ ...said(KEPT), agentId: AGENT_ID, call: OWN_TRANSCRIPT }],
            },
          },
        },
      },
    },
  );

  fakeAppBridge({
    requestAppState: () => Promise.resolve(structuredClone(document)),
    onAppState: () => () => undefined,
  });

  function Transcript() {
    const { messages } = useAgentTranscript({ transcript: TRANSCRIPT, shown: true });

    return createElement(
      "ol",
      null,
      messages.map((message) => createElement("li", { key: message.id }, message.id)),
    );
  }

  const list = window.document.createElement("div");
  root = createRoot(list);
  act(() => root?.render(withQueryClient(createElement(Transcript))));

  return list;
}

function textsIn(list: HTMLElement): readonly string[] {
  return [...list.querySelectorAll("li")].map((row) => row.textContent ?? "");
}

test.each([
  { applied: true, drawn: KEPT },
  { applied: false, drawn: FOLLOWED },
])(
  "an agent's transcript draws its turns kept on the device only once the host applied sync-transcripts, whatever the preference (applied: $applied)",
  async ({ applied, drawn }) => {
    const list = mountTranscript(applied);

    await vi.waitFor(() => assert.deepEqual(textsIn(list), [drawn]));
  },
);
