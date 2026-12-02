import { describe, expect, it } from "vitest";
import { type CarriedDraft, carryDraft, type DraftEnd } from "./inbox-draft.js";

function box(held: CarriedDraft | undefined): DraftEnd & { readonly holds: () => string } {
  let now = held;

  return {
    room: () => now === undefined,
    take: () => {
      const taken = now;
      now = undefined;

      return taken;
    },
    lay: (draft) => {
      now = draft;
    },
    holds: () => now?.words ?? "",
  };
}

describe("carryDraft", () => {
  it("carries the words typed into the box that takes the swap's place", () => {
    const chat = box({ words: "Ship it", files: [] });
    const inbox = box(undefined);

    carryDraft(chat, inbox);

    expect([chat.holds(), inbox.holds()]).toEqual(["", "Ship it"]);
  });

  it("keeps them in the box they were typed in where the other holds words of its own", () => {
    const chat = { ...box({ words: "Ship it", files: [] }), lay: () => undefined };
    const inbox = box({ words: "Hold on", files: [] });

    carryDraft(chat, inbox);

    expect([chat.holds(), inbox.holds()]).toEqual(["Ship it", "Hold on"]);
  });
});
