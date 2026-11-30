import assert from "node:assert/strict";
import { test } from "vitest";
import { AGENT_KIND, AGENT_STATUS } from "./agent-wire.js";
import { dmsListOf } from "./dms-list-model.js";
import { MANAGER_SORT } from "./workspace-managers-model.js";

/**
 * dms-list-model.test.ts -- the DMs list as the iOS app's DMs tab stands
 * it: Managers and the reader's agents once each, unread first, then the
 * pinned in pin order, then the reader's sort, and the badge's count of
 * the unread. Synthetic ids; each agent's settle time is when it last moved.
 */

function agent(
  id: string,
  fields: {
    readonly movedAt: number;
    readonly manager?: boolean;
    readonly title?: string;
    readonly archivedAt?: number;
    readonly saidAt?: number;
    readonly readThrough?: number;
    readonly markedUnread?: true;
  },
) {
  return {
    id,
    ...(fields.manager === true ? { kind: AGENT_KIND.MANAGER } : undefined),
    taskId: fields.manager === true ? null : "task-1",
    workspaceId: "workspace-1",
    createdAt: 0,
    status: AGENT_STATUS.COMPLETED,
    settledAt: fields.movedAt,
    title: fields.title ?? id,
    ...(fields.archivedAt === undefined ? undefined : { archivedAt: fields.archivedAt }),
    ...(fields.saidAt === undefined ? undefined : { saidAt: fields.saidAt }),
    ...(fields.readThrough === undefined ? undefined : { readThrough: fields.readThrough }),
    ...(fields.markedUnread === undefined ? undefined : { markedUnread: fields.markedUnread }),
  };
}

test("leads with the unread, then the pinned in pin order, then the rest by name, each agent once, a Manager only from the workspace's Managers", () => {
  const saidUnread = agent("manager-said", {
    manager: true,
    movedAt: 5,
    saidAt: 9,
    readThrough: 2,
  });

  const saidRead = agent("manager-read", { manager: true, movedAt: 6, saidAt: 2, readThrough: 9 });
  const asking = agent("coder-asking", { movedAt: 7 });
  const marked = agent("coder-marked", { movedAt: 3, markedUnread: true });
  const pinnedFirst = agent("coder-pinned-a", { movedAt: 1 });
  const pinnedSecond = agent("coder-pinned-b", { movedAt: 1 });
  const zulu = agent("coder-zulu", { movedAt: 8, title: "Zulu" });
  const alpha = agent("coder-alpha", { movedAt: 1, title: "Alpha" });
  const archived = agent("coder-archived", { movedAt: 9, archivedAt: 9, markedUnread: true });
  // Note that a Manager the reader started stands nowhere while the workspace's Managers list holds it not, as with Managers turned off.
  const hidden = agent("manager-hidden", { manager: true, movedAt: 9, saidAt: 9, readThrough: 1 });

  const list = dmsListOf({
    managers: [saidUnread, saidRead],
    // Note that the reader started the read Manager too, which is listed once.
    started: [saidRead, hidden, asking, marked, pinnedFirst, pinnedSecond, zulu, alpha, archived],
    pins: [
      { agentId: "coder-pinned-b", taskId: "task-1", pinnedAt: 10, pinPosition: "a1" },
      { agentId: "coder-pinned-a", taskId: "task-1", pinnedAt: 20, pinPosition: "a0" },
    ],
    waiting: new Map([["coder-asking", 2]]),
    sort: MANAGER_SORT.NAME,
  });

  assert.deepEqual(
    list.rows.map((row) => [row.agent.id, row.unread, row.pinned, row.needsYou]),
    [
      ["coder-asking", true, false, 2],
      ["manager-said", true, false, 0],
      ["coder-marked", true, false, 0],
      ["coder-pinned-a", false, true, 0],
      ["coder-pinned-b", false, true, 0],
      ["coder-alpha", false, false, 0],
      ["manager-read", false, false, 0],
      ["coder-zulu", false, false, 0],
    ],
  );
  assert.equal(list.unread, 3);
});
