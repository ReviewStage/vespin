// search-field-model.test.ts -- a list that comes back in front after resting never stands filtered by words its new, empty field does not show.

import { describe, expect, it } from "vitest";
import {
  heldSearchField,
  SEARCH_FIELD_STANDS,
  type SearchFieldStands,
} from "./search-field-model.js";

/** The system's field as the list sees it: the words it shows, which only the field's own typing or `setText` changes. */
function systemField() {
  const field = {
    shown: "",
    setText: (text: string) => {
      field.shown = text;
    },
    focus: () => undefined,
  };

  return field;
}

/**
 * A list mounted with no words, its field typed into, then resting under
 * pages pushed over it, which takes its field down, and standing again under
 * a new field: the words the list then keeps and the new field shows.
 */
function restAndStandAgain(stands: SearchFieldStands) {
  const held = heldSearchField<ReturnType<typeof systemField>>("");
  held.stand("", stands);
  const first = systemField();
  held.current = first;
  first.shown = "gemini";
  held.current = null;

  const kept = held.stand("gemini", stands);
  const rebuilt = systemField();
  held.current = rebuilt;

  return { kept, shown: rebuilt.shown };
}

describe("heldSearchField", () => {
  it("drops a list's words as it stands again with its field behind the bar's button", () => {
    expect(restAndStandAgain(SEARCH_FIELD_STANDS.BEHIND_BUTTON)).toEqual({ kept: "", shown: "" });
  });

  it("keeps a list's words and shows them in its new field as it stands again with its field open", () => {
    expect(restAndStandAgain(SEARCH_FIELD_STANDS.OPEN)).toEqual({
      kept: "gemini",
      shown: "gemini",
    });
  });
});
