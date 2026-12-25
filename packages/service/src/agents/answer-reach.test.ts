import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Viewer } from "@repo/wire";
import { type AgentViewer, seesSide, sharedAbroad, writesSide } from "./answer-reach.js";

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
      onPrivateSide: false,
      privateManagerId: null,
      ...side,
    },
  });

const PUBLIC = viewerOn({});
const CHIEF = viewerOn({ soleReader: "owner", seesPrivate: true });
const PRIVATE = viewerOn({ onPrivateSide: true, privateManagerId: SIDE });
const ORPHAN = viewerOn({ onPrivateSide: true });

const under = (privateManagerId: string | null) => ({
  isPrivate: privateManagerId !== null,
  privateManagerId,
});

const ORPHANED = { isPrivate: true, privateManagerId: null };

it.each([
  ["a private task to a public agent", PUBLIC, under(SIDE), false],
  ["a private task to a Chief of Staff", CHIEF, under(SIDE), true],
  ["a private task a Chief of Staff shares abroad", sharedAbroad(CHIEF), under(SIDE), false],
  ["its own Manager's task to a private agent", PRIVATE, under(SIDE), true],
  ["another Manager's task to a private agent", PRIVATE, under(OTHER_SIDE), false],
  ["a public task to a private agent", PRIVATE, under(null), true],
  ["an orphaned private task to an orphan", ORPHAN, ORPHANED, false],
] as const)("shows %s only from its own side", (_name, viewer, row, expected) => {
  assert.equal(seesSide(viewer, row), expected);
});

it.each([
  ["a public agent on a public task", PUBLIC, under(null), true],
  ["a public agent on a private task", PUBLIC, under(SIDE), false],
  ["a private agent on a public task", PRIVATE, under(null), false],
  ["a private agent on its own Manager's task", PRIVATE, under(SIDE), true],
  ["a private agent on another private Manager's task", PRIVATE, under(OTHER_SIDE), false],
  ["an orphan on a public task", ORPHAN, under(null), false],
  ["a Chief of Staff on a public task", CHIEF, under(null), true],
  ["a Chief of Staff on a private task", CHIEF, under(SIDE), true],
] as const)("writes %s only on its own side", (_name, viewer, row, expected) => {
  assert.equal(writesSide(viewer, row), expected);
});
