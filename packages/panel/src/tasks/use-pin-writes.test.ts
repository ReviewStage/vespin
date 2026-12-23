// @vitest-environment jsdom

import { AGENT_CALL_FAILURE, type AgentAgentAnswer } from "@repo/features/agent-view";
import { ACT_KIND } from "@repo/host/acts";
import type { PortActPayload } from "@repo/host/contract";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { signedInAs } from "../testing/app-state.js";
import { settledWrites, withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { type PinWrites, usePinWrites } from "./use-pin-writes.js";

type AgentPinSent = PortActPayload<typeof ACT_KIND.AGENTS_PIN>;

const AGENT = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";

const DANA = signedInAs({ id: "user-dana", email: "dana@example.com", name: "Dana" });

const ROBIN = signedInAs({ id: "user-robin", email: "robin@example.com", name: "Robin" });

let root: Root | undefined;

let sent: AgentPinSent[] = [];

let answers: PromiseWithResolvers<AgentAgentAnswer>[] = [];

beforeEach(() => {
  sent = [];
  answers = [];
  fakeActPort({
    [ACT_KIND.AGENTS_PIN]: (payload) => {
      const answer = Promise.withResolvers<AgentAgentAnswer>();
      sent.push(payload);
      answers.push(answer);

      return answer.promise;
    },
  });
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function pinWrites(): PinWrites {
  let writes: PinWrites | undefined;

  function Drawing(): null {
    writes = usePinWrites(() => new Map());

    return null;
  }

  writeAppState(DANA);
  root = createRoot(document.createElement("div"));
  act(() => root?.render(withQueryClient(createElement(Drawing))));

  if (writes === undefined) throw new Error("The pin writes were not drawn.");

  return writes;
}

const REFUSED: AgentAgentAnswer = { failure: AGENT_CALL_FAILURE.UNANSWERED };

test("an agent's pins and moves are sent one at a time in the order they were made, a refused one included", async () => {
  const { onPinAgent, onMovePins } = pinWrites();
  const pin = { agentId: AGENT, pinned: true };
  const move = { agentId: AGENT, pinned: true, position: "a1" };
  const unpin = { agentId: AGENT, pinned: false };

  onPinAgent(AGENT, true);
  onMovePins([{ agent: true, id: AGENT, position: "a1" }]);
  onPinAgent(AGENT, false);
  await vi.waitFor(() => expect(sent).toEqual([pin]));

  answers[0]?.resolve(REFUSED);
  await vi.waitFor(() => expect(sent).toEqual([pin, move]));

  answers[1]?.resolve(REFUSED);
  await vi.waitFor(() => expect(sent).toEqual([pin, move, unpin]));

  answers[2]?.resolve(REFUSED);
  await settledWrites();
});

test("a pin and a move still waiting when another account signs in are never sent", async () => {
  const { onPinAgent, onMovePins } = pinWrites();

  onPinAgent(AGENT, true);
  onMovePins([{ agent: true, id: AGENT, position: "a1" }]);
  onPinAgent(AGENT, false);
  await vi.waitFor(() => expect(sent).toHaveLength(1));

  act(() => writeAppState(ROBIN));
  answers[0]?.resolve(REFUSED);
  await settledWrites();

  expect(sent).toEqual([{ agentId: AGENT, pinned: true }]);
});
