import { expect, it } from "vitest";
import {
  type AskStatus,
  confirmStatusAsk,
  type SetStatus,
  type StatusWriter,
  statusAskOf,
  withAskStatus,
} from "./status-ask-model.js";
import { TASK_STATUS } from "./task-wire.js";

it("writes once, stopping agents, when a related row's question is confirmed on a page that asks", () => {
  const writes: Parameters<SetStatus>[] = [];
  const pageAsks: Parameters<AskStatus>[] = [];

  const writer: StatusWriter = {
    setStatus: (...write) => writes.push(write),
    workingAgents: () => 2,
  };

  const overview = withAskStatus(writer, (...ask) => pageAsks.push(ask));
  const ask = statusAskOf(overview, false, "related", TASK_STATUS.DONE);

  if (ask === undefined) throw new Error("A task with working agents settled without asking.");
  expect(writes).toEqual([]);

  confirmStatusAsk(overview, ask);

  expect(writes).toEqual([["related", TASK_STATUS.DONE, true]]);
  expect(pageAsks).toEqual([]);
});
