import { describe, expect, it } from "vitest";
import { hostedPorts, portsChipShown } from "./agent-ports-model.js";
import { HOSTED_CALL_FAILURE } from "./hosted-failure.js";
import type { AgentSharedPortAnswerView } from "./port-forward-acts.js";

const LISTED = { running: true, ports: [3000] };

describe("hostedPorts", () => {
  it.each<[string, AgentSharedPortAnswerView | undefined, boolean]>([
    ["not read yet", undefined, false],
    ["read failed", { failure: HOSTED_CALL_FAILURE.UNANSWERED }, false],
    ["the deployment has no preview links", { shared: null, shareable: false }, false],
    ["the deployment has preview links", { shared: null, shareable: true }, true],
    ["an older service that does not say", { shared: null }, true],
  ])("offers Share only once a read says it can: %s", (_case, linked, shareable) => {
    expect(hostedPorts(LISTED, linked).shareable).toBe(shareable);
  });
});

describe("portsChipShown", () => {
  const NONE = { ports: [], shared: undefined };
  const LISTENING = { ports: [{ port: 3000, label: undefined }], shared: undefined };

  it.each([
    ["a Manager with no ports", true, false, NONE, false],
    ["a Manager whose server listens", true, false, LISTENING, true],
    ["a Manager whose popover is open", true, true, NONE, true],
    ["a coding agent with no ports", false, false, NONE, true],
  ])("%s", (_case, manager, open, view, shown) => {
    expect(portsChipShown({ manager, open, view })).toBe(shown);
  });
});
