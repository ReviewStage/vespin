import { expect, it } from "vitest";
import { matchingShareRecipients, sharePickedOf, shareRecipients } from "./ios-share-page-model.js";
import { SHARE_DESTINATION_KIND } from "./ios-share-wire.js";

it("shows a thread only while the Manager it belongs to is the one picked", () => {
  const chief = { id: "m-chief", kind: SHARE_DESTINATION_KIND.MANAGER };
  const release = { id: "m-release", kind: SHARE_DESTINATION_KIND.MANAGER };
  const open = { to: "m-chief", root: "root-1" };

  expect(sharePickedOf(chief, open)).toEqual({ ...chief, thread: "root-1" });
  expect(sharePickedOf(chief, undefined)).toEqual(chief);
  expect(sharePickedOf(release, open)).toEqual(release);
  expect(sharePickedOf(undefined, open)).toBeUndefined();
});

it("lists the chief, then Managers, then agents, newest first, and finds an agent by its task", () => {
  const manager = (id: string, name: string, at: number) => ({
    kind: SHARE_DESTINATION_KIND.MANAGER,
    id,
    name,
    at,
  });

  const agent = (id: string, name: string, task: string, at: number) => ({
    kind: SHARE_DESTINATION_KIND.AGENT,
    id,
    name,
    task,
    at,
  });

  const recipients = shareRecipients({
    workspaceId: "w",
    chief: manager("chief", "Chief of Staff", 1),
    rows: [
      agent("old", "Refresh fix", "Fix the refresh on resume", 8),
      manager("growth", "Growth", 2),
      {
        kind: SHARE_DESTINATION_KIND.THREAD,
        id: "thread",
        title: "Fix the refresh",
        agentId: "old",
        holder: "Refresh fix",
        at: 99,
      },
      agent("new", "Widget counts", "Inbox widget", 9),
      manager("release", "Release captain", 3),
    ],
  });

  expect(recipients.map((row) => row.id)).toEqual(["chief", "release", "growth", "new", "old"]);

  const found = (search: string) => matchingShareRecipients(recipients, search).map(({ id }) => id);

  expect(found("f")).toEqual(["chief", "old"]);
  expect(found("Resume fix")).toEqual(["old"]);
  expect(shareRecipients(undefined)).toEqual([]);
});
