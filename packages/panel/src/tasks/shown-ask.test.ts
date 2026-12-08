import { describe, expect, it } from "vitest";
import { shownAskOf } from "./shown-ask.js";

const NOW = 1_000_000;

function item(
  id: string,
  postedAt: number,
  more: { asking?: boolean; remindAt?: number; title?: string } = {},
) {
  return { id, agentId: `agent-${id}`, title: `Thread ${id}`, postedAt, ...more };
}

describe("shownAskOf", () => {
  it("shows the newest due ask with words, passing over a reminded, a blank, and a note", () => {
    const shown = shownAskOf(
      [
        item("old", NOW - 30, { asking: true }),
        item("note", NOW - 5, { asking: false }),
        item("new", NOW - 10, { asking: true }),
        item("snoozed", NOW - 1, { asking: true, remindAt: NOW + 60 }),
        item("blank", NOW - 2, { asking: true, title: "  \n" }),
      ],
      NOW,
    );

    expect(shown).toEqual({
      itemId: "new",
      agentId: "agent-new",
      words: "Thread new",
      asking: true,
    });
  });

  it("shows nothing when every ask is reminded for later", () => {
    expect(shownAskOf([item("snoozed", NOW - 1, { remindAt: NOW + 60 })], NOW)).toBeUndefined();
  });
});
