// sidebar-writes-drawn.test.ts -- a repository kept at the top, or let go, stands so while the account's read still holds the pins before it.

import { describe, expect, it } from "vitest";
import { repositoryPinsWith } from "./sidebar-writes-drawn.js";

/** The account's pins as read: the API repository kept first, then the web one, newest first. */
const READ = [
  { repository: "acme/web", pinnedAt: 2_000 },
  { repository: "acme/api", pinnedAt: 1_000 },
] as const;

describe("the repositories kept at the top while a press is out", () => {
  it("stand a repository pressed in at the top and leave out one pressed away", () => {
    const pending = new Map([
      ["acme/mobile", { pinned: true, at: 3_000 }],
      ["acme/api", { pinned: false, at: 3_000 }],
    ]);

    expect(repositoryPinsWith(READ, pending).map(({ repository }) => repository)).toEqual([
      "acme/mobile",
      "acme/web",
    ]);
  });
});
