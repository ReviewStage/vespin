// mention-source-model.test.ts -- an `@` typed in a reply box offers the people of the workspace's one shared source, a pick writing the mention's link, and an agent's box lists agents as the panel does.

import { agentCandidate, mentionOffer, personCandidate } from "@repo/features/mention-offer";
import { describe, expect, it } from "vitest";
import {
  MENTION_PICK,
  mentionPickOf,
  offeredRowId,
  placeMentionSources,
  type WorkspaceMentions,
} from "./mention-source-model.js";

/** The workspace's shared source, holding its people alone. */
const shared: WorkspaceMentions = {
  workspaceId: "workspace-1",
  step: "acme",
  agents: [],
  tasks: [],
  people: [
    personCandidate(
      { userId: "user-1", name: "Charles Pan", email: "charles@acme.dev" },
      false,
      "acme",
    ),
  ],
  threads: [],
  automations: [],
  machines: [],
  readerId: undefined,
  pending: new Set(),
};

/** A Manager chat thread's reply box, on no task, reading nothing of its own. */
const replyBox = {
  taskId: undefined,
  agentId: "manager-1",
  typed: false,
  found: [],
  describing: false,
  followerIds: new Set<string>(),
  pages: [],
  pullRequests: [],
  files: { rows: [], found: () => [] },
  pending: new Set<never>(),
};

describe("placeMentionSources", () => {
  it("offers a reply box's `@` the shared source's people, a pick writing the person's mention link", () => {
    const sources = placeMentionSources(shared, replyBox);
    const offered = mentionOffer({ ...sources, description: [], dates: () => [] }, "char");
    const group = offered.groups.find((each) => each.rows.some((row) => "target" in row));
    const row = group?.rows[0];

    expect(row?.name).toBe("Charles Pan");

    const pick = mentionPickOf(
      offered,
      group?.title ?? "",
      row === undefined ? "" : offeredRowId(row),
    );

    expect(pick).toEqual({
      kind: MENTION_PICK.PILL,
      pill: expect.objectContaining({
        markdown: "[@Charles Pan](https://vespin.dev/acme/person/user-1)",
      }),
    });
  });

  it("lists the place's own agents first, leaves out the box's own, and offers an archived one only once a word is typed", () => {
    const agent = (id: string, taskId: string, archived = false) => ({
      ...agentCandidate({ id, name: id }, "acme"),
      taskId,
      archived,
    });

    const withAgents = {
      ...shared,
      agents: [agent("other", "task-2"), agent("mine", "task-1"), agent("self", "task-1")],
    };

    const box = {
      ...replyBox,
      taskId: "task-1",
      agentId: "self",
      found: [agent("gone", "task-3", true)],
    };

    const ids = (typed: boolean) =>
      placeMentionSources(withAgents, { ...box, typed }).agents.map((row) => row.id);

    expect(ids(false)).toEqual(["mine", "other"]);
    expect(ids(true)).toEqual(["mine", "other", "gone"]);
  });
});
