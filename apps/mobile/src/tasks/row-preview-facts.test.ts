import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { TURN_STATUS } from "@repo/wire";
import { afterEach, describe, expect, it, vi } from "vitest";
import { managerRowPreview } from "./row-preview-facts.js";

const PICTURE = "https://avatars.githubusercontent.com/u/1";

const MANAGER_FACTS = {
  name: "Release",
  readerId: "ada",
  pictureOf: (userId: string | undefined) => (userId === "ada" ? PICTURE : undefined),
  shared: false,
  counts: [],
};

const FACE = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE };

const MANAGER: ListedAgent = {
  id: "manager",
  taskId: null,
  model: "claude-opus-5-5",
  effort: "high",
  title: "Release",
  kind: AGENT_KIND.MANAGER,
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  workspaceId: "workspace",
  repository: null,
  startedBy: { userId: "ada", name: "Ada" },
};

describe("managerRowPreview", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("words a usage limit's reset for the day the card is drawn", () => {
    const resetsAt = new Date(2027, 0, 2, 15).getTime();

    const held: ListedAgent = {
      ...MANAGER,
      status: AGENT_STATUS.RUNNING,
      turn: { id: "turn", status: TURN_STATUS.PAUSED, queuedAt: 0, waitsUntil: resetsAt },
    };

    vi.useFakeTimers({ now: new Date(2027, 0, 1, 15) });
    expect(managerRowPreview(held, FACE, MANAGER_FACTS)).toMatchObject({
      held: expect.stringMatching(/Resets Sat/u),
    });

    vi.setSystemTime(new Date(2027, 0, 2, 9));
    expect(managerRowPreview(held, FACE, MANAGER_FACTS)).toMatchObject({
      held: expect.stringMatching(/Resets 3:00/u),
    });
  });

  it("names and pictures who started it only where others share the workspace", () => {
    expect(managerRowPreview(MANAGER, FACE, MANAGER_FACTS)).toMatchObject({ startedBy: undefined });
    expect(managerRowPreview(MANAGER, FACE, { ...MANAGER_FACTS, shared: true })).toMatchObject({
      startedBy: { id: "ada", name: "Ada", picture: PICTURE, you: true, at: 1 },
    });
  });
});
