// @vitest-environment jsdom

import assert from "node:assert/strict";
import type { Replay } from "@repo/features/agent-replay";
import { ACT_KIND } from "@repo/host/acts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { KeptPoolProvider } from "../kept-pool.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { ReplayCard, type ReplayPlace } from "./replay-card.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SOURCE = "7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

const PLACE: ReplayPlace = {
  agents: [],
  startedBy: undefined,
  readerId: undefined,
  tile: () => undefined,
  card: () => null,
  onOpen: undefined,
  pullRequests: new Map(),
  readAgent: undefined,
  openGitHub: () => undefined,
  shown: true,
  message: () => null,
};

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

async function transcriptsReadFor(replay: Replay): Promise<readonly unknown[]> {
  const read: unknown[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind === ACT_KIND.AGENTS_TRANSCRIPT) read.push(request.payload);

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  handState({});
  root = createRoot(document.body.appendChild(document.createElement("div")));

  act(() =>
    root?.render(
      withQueryClient(
        createElement(KeptPoolProvider, {
          value: true,
          children: createElement(ReplayCard, { replay, place: PLACE, taskId: undefined }),
        }),
      ),
    ),
  );
  await settleQueries();

  return read;
}

test("a replay that carries no transcript reads none inside the kept pool", async () => {
  const read = await transcriptsReadFor({
    agentId: SOURCE,
    preamble: "Replaying the source agent.",
    steps: [],
    totalSteps: 0,
  });

  assert.deepEqual(read, []);
});
