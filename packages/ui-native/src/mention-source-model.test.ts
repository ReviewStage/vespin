// mention-source-model.test.ts -- an `@` typed in a reply box offers the people of the workspace's one shared source, and a pick writes the mention's link.

import { mentionOffer, personCandidate } from "@repo/features/mention-offer";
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
});
