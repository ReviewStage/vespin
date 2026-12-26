import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Viewer } from "@repo/wire";
import { type AgentViewer, readsUnder, sharedAbroad, writesUnder } from "./answer-reach.js";

const SIDE = randomUUID();
const OTHER_SIDE = randomUUID();

const viewerOn = (side: Partial<AgentViewer["side"]>): AgentViewer =>
  Viewer.cases.Agent.make({
    agentId: randomUUID(),
    userId: "owner",
    scope: { taskId: null, repository: null },
    side: {
      soleReader: null,
      seesPrivate: false,
      privateManagerId: null,
      ...side,
    },
  });

const PUBLIC = viewerOn({});
const CHIEF = viewerOn({ soleReader: "owner", seesPrivate: true });
const PRIVATE = viewerOn({ privateManagerId: SIDE });

it.each([
  ["a private task to a public agent", PUBLIC, SIDE, false],
  ["a private task to a Chief of Staff", CHIEF, SIDE, true],
  ["a private task a Chief of Staff shares abroad", sharedAbroad(CHIEF), SIDE, false],
  ["its own Manager's task to a private agent", PRIVATE, SIDE, true],
  ["another Manager's task to a private agent", PRIVATE, OTHER_SIDE, false],
  ["a public task to a private agent", PRIVATE, null, true],
] as const)("shows %s only from its own side", (_name, viewer, managerId, expected) => {
  assert.equal(readsUnder(viewer, managerId), expected);
});

it.each([
  ["a public agent on a public task", PUBLIC, null, true],
  ["a public agent on a private task", PUBLIC, SIDE, false],
  ["a private agent on a public task", PRIVATE, null, false],
  ["a private agent on its own Manager's task", PRIVATE, SIDE, true],
  ["a private agent on another private Manager's task", PRIVATE, OTHER_SIDE, false],
  ["a Chief of Staff on a public task", CHIEF, null, true],
  ["a Chief of Staff on a private task", CHIEF, SIDE, true],
] as const)("writes %s only on its own side", (_name, viewer, managerId, expected) => {
  assert.equal(writesUnder(viewer, managerId), expected);
});
