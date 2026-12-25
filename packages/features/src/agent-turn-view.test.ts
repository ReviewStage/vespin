import { TURN_STATUS } from "@repo/wire";
import { expect, it } from "vitest";
import { agentTurnView } from "./agent-turn-view.js";

it("keeps a paused turn's wait on its device", () => {
  const turn = agentTurnView({
    id: "0b54f6a5-3a1c-4c0e-9d6e-0d5f7f1f2a11",
    queuedAt: 1_000,
    status: TURN_STATUS.PAUSED,
    stopAsked: false,
    failure: undefined,
    waitsUntil: null,
    waitsOnCap: false,
    waitsOnDevice: true,
  });

  expect(turn).toMatchObject({ status: TURN_STATUS.PAUSED, waitsOnDevice: true });
});
