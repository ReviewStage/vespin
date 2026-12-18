import { describe, expect, test } from "vitest";
import {
  agentChipReach,
  CHIP_REACH,
  closedChipNote,
  entityChipReach,
  joinedChipReach,
  MESSAGE_QUOTE,
  messageChipReach,
  reachAgentOf,
  reachedChipName,
  workspaceChipReach,
  workspaceMember,
} from "./chip-reach.js";
import { ENTITY_KIND, type Entity } from "./entity-kind.js";
import { TASKS_READ } from "./tasks-view.js";

const AGENT: Entity = { kind: ENTITY_KIND.AGENT, agentId: "a1" };

const MESSAGE: Entity = { kind: ENTITY_KIND.MESSAGE, agentId: "a1", messageId: "m1" };

const WRITTEN = "Written label";

describe("an agent chip", () => {
  test("keeps its name once the agent is listed or read", () => {
    const listed = agentChipReach({ listed: true, found: false, gone: false });
    const read = agentChipReach({ listed: false, found: true, gone: false });

    expect(reachedChipName(listed, WRITTEN, WRITTEN, AGENT.kind)).toBe(WRITTEN);
    expect(reachedChipName(read, "Live name", WRITTEN, AGENT.kind)).toBe("Live name");
  });

  test("draws only its kind word while the agent is still being read", () => {
    const reach = agentChipReach({ listed: false, found: false, gone: false });

    expect(reach).toBe(CHIP_REACH.READING);
    expect(reachedChipName(reach, WRITTEN, WRITTEN, AGENT.kind)).toBe("Agent");
    expect(reachedChipName(reach, "Live name", WRITTEN, AGENT.kind)).toBe("Live name");
  });

  test("closes when the service answers that the agent can't be read", () => {
    const reach = agentChipReach({ listed: false, found: false, gone: true });

    expect(reach).toBe(CHIP_REACH.CLOSED);
    expect(reachedChipName(reach, "Live name", WRITTEN, AGENT.kind)).toBe("Agent");
    expect(closedChipNote(AGENT.kind)).toBe("You can't open this agent.");
  });
});

describe("a message chip", () => {
  test("stays open on a quote its sender kept, though its agent is closed", () => {
    expect(messageChipReach(CHIP_REACH.CLOSED, MESSAGE_QUOTE.SHOWN)).toBe(CHIP_REACH.OPEN);
  });

  test("closes only when its agent is closed and its quote is refused", () => {
    expect(messageChipReach(CHIP_REACH.CLOSED, MESSAGE_QUOTE.REFUSED)).toBe(CHIP_REACH.CLOSED);
    expect(messageChipReach(CHIP_REACH.CLOSED, MESSAGE_QUOTE.READING)).toBe(CHIP_REACH.READING);
    expect(messageChipReach(CHIP_REACH.READING, MESSAGE_QUOTE.REFUSED)).toBe(CHIP_REACH.READING);
    expect(closedChipNote(MESSAGE.kind)).toBe("You can't open this message.");
  });
});

test("a chip into a workspace the reader isn't in is closed, and reading until workspaces land", () => {
  expect(workspaceChipReach(false)).toBe(CHIP_REACH.CLOSED);
  expect(workspaceChipReach(undefined)).toBe(CHIP_REACH.READING);
  expect(joinedChipReach(workspaceChipReach(true), CHIP_REACH.READING)).toBe(CHIP_REACH.READING);
  expect(joinedChipReach(CHIP_REACH.OPEN, workspaceChipReach(false))).toBe(CHIP_REACH.CLOSED);
});

test("the reader is known to be outside a workspace only once their workspaces are read", () => {
  const stage = [{ id: "w1", slug: "stage" }];

  expect(workspaceMember([], undefined, "stage")).toBeUndefined();
  expect(workspaceMember([], TASKS_READ.FAILED, "stage")).toBeUndefined();
  expect(workspaceMember(stage, undefined, "stage")).toBe(true);
  expect(workspaceMember(stage, TASKS_READ.READY, "other")).toBe(false);
});

test("a quote its sender kept opens a message chip even outside the reader's workspaces", () => {
  const closed = { member: false, agent: CHIP_REACH.CLOSED } as const;

  expect(entityChipReach(MESSAGE, { ...closed, quote: MESSAGE_QUOTE.SHOWN })).toBe(CHIP_REACH.OPEN);
  expect(entityChipReach(MESSAGE, { ...closed, quote: MESSAGE_QUOTE.REFUSED })).toBe(
    CHIP_REACH.CLOSED,
  );
  expect(entityChipReach(AGENT, { ...closed, quote: MESSAGE_QUOTE.SHOWN })).toBe(CHIP_REACH.CLOSED);
});

test("an inbox item kept under an agent is held to that agent, and one under a task only to its workspace", () => {
  const underAgent: Entity = { kind: ENTITY_KIND.INBOX_ITEM, agentId: "a1", itemId: "i1" };
  const underTask: Entity = { kind: ENTITY_KIND.INBOX_ITEM, taskId: "t1", itemId: "i1" };

  expect(reachAgentOf(underAgent)).toBe("a1");
  expect(reachAgentOf(underTask)).toBeUndefined();
});

test("a chip that names nothing in a workspace, such as a date, is never held back", () => {
  const date: Entity = { kind: ENTITY_KIND.DATE, start: "2026-12-18" };
  const read = { member: false, agent: CHIP_REACH.CLOSED, quote: MESSAGE_QUOTE.REFUSED } as const;

  expect(entityChipReach(date, read)).toBe(CHIP_REACH.OPEN);
});
