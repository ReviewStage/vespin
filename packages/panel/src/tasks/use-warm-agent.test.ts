// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CHAT } from "@repo/features/agent-wire";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { useWarmAgent } from "./use-warm-agent.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let sent: AnyAct[] = [];
let root: Root | undefined;

function answer(request: AnyAct): Promise<FakeActAnswer> {
  sent.push(request);

  return Promise.resolve({ status: FAKE_ANSWER.UNKNOWN_ACT });
}

beforeEach(() => {
  sent = [];
  fakeActs({ act: answer });
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  });
}

function Warmed({ agentId, warmable }: { agentId: string; warmable: boolean }) {
  useWarmAgent(agentId, warmable);

  return null;
}

const chatsSaid = () =>
  sent.flatMap((each) => (each.kind === ACT_KIND.AGENTS_WARM ? [each.payload.chat] : []));

test("an agent turning unwarmable while shown is never said hidden, and leaving it is", async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(createElement(Warmed, { agentId: "agent-1", warmable: true })));
  await settle();

  act(() => root?.render(createElement(Warmed, { agentId: "agent-1", warmable: false })));
  await settle();
  assert.deepEqual(chatsSaid(), [AGENT_CHAT.SHOWN]);

  act(() => root?.unmount());
  root = undefined;
  await settle();
  assert.deepEqual(chatsSaid(), [AGENT_CHAT.SHOWN, AGENT_CHAT.HIDDEN]);
});
