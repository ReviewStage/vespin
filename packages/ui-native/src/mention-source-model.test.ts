import { mentionPaths, taskCandidate } from "@repo/features/mention-offer";
import { describe, expect, it } from "vitest";
import { placeMentionSources, type WorkspaceMentions } from "./mention-source-model.js";

const STEP = "stage";

const shared: WorkspaceMentions = {
  workspaceId: "workspace-1",
  step: STEP,
  agents: [],
  tasks: [
    taskCandidate({ id: "task-own", name: "Fix the refresh" }, "STAG-1", STEP),
    taskCandidate({ id: "task-other", name: "Ship the release" }, "STAG-2", STEP),
  ],
  people: [],
  threads: [],
  automations: [],
  machines: [],
  readerId: undefined,
  pending: new Set(),
};

describe("placeMentionSources", () => {
  // Note that the panel leaves a box's own task out of its Tasks in every box on it, not only in its description, and iOS now does the same.
  it("offers every task but the box's own, in a composer on that task", () => {
    const sources = placeMentionSources(shared, {
      taskId: "task-own",
      agentId: undefined,
      typed: false,
      found: [],
      followerIds: new Set(),
      pages: [],
      pullRequests: [],
      files: mentionPaths([]),
      pending: new Set(),
    });

    expect(sources.tasks.map((task) => task.name)).toEqual(["Ship the release"]);
  });
});
