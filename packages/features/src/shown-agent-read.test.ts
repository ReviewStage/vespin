/**
 * shown-agent-read.test.ts -- an agent the task list doesn't hold, such as a Manager's Settings opened for one, stands as reading only while a read of it runs, and as unread once every read ended without it.
 */

import assert from "node:assert/strict";
import { describe, it } from "vitest";
import {
  type OwnAgentRead,
  SHOWN_AGENT,
  type ShownAgentStanding,
  shownAgentRead,
} from "./shown-agent-read.js";
import { TASKS_READ } from "./tasks-view.js";

/** The agent a read names, as a page draws it. */
const MANAGER = { id: "manager", kind: "manager" } as const;

/** The agent's own read, as the page asked it. */
function own(read: Partial<OwnAgentRead<typeof MANAGER>>): OwnAgentRead<typeof MANAGER> {
  return { asked: true, running: false, answered: false, failed: false, agent: undefined, ...read };
}

describe("shownAgentRead", () => {
  it.each<
    [
      string,
      (typeof TASKS_READ)[keyof typeof TASKS_READ],
      OwnAgentRead<typeof MANAGER>,
      ShownAgentStanding,
    ]
  >([
    ["the list still reads", TASKS_READ.READING, own({ asked: false }), SHOWN_AGENT.READING],
    ["its own read runs", TASKS_READ.READY, own({ running: true }), SHOWN_AGENT.READING],
    [
      "its own read names it",
      TASKS_READ.READY,
      own({ answered: true, agent: MANAGER }),
      SHOWN_AGENT.SHOWN,
    ],
    [
      "its own read answered without it",
      TASKS_READ.READY,
      own({ answered: true }),
      SHOWN_AGENT.UNREAD,
    ],
    [
      "the list and its own read both failed",
      TASKS_READ.FAILED,
      own({ failed: true }),
      SHOWN_AGENT.UNREAD,
    ],
    [
      "a retry runs after it answered without it",
      TASKS_READ.READY,
      own({ running: true, answered: true }),
      SHOWN_AGENT.READING,
    ],
  ])(
    "an agent the list doesn't hold, where %s, stands as it is read",
    (_, list, read, standing) => {
      assert.equal(shownAgentRead(undefined, list, read).standing, standing);
    },
  );
});
