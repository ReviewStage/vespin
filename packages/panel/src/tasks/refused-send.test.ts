import { expect, test } from "vitest";
import { heldAhead } from "./refused-send.js";

const boxOf = (text: string) => ({ text, attachments: [] });

test("unsent words go a blank line ahead of the words written since, and stay out of a box they do not fit", () => {
  const joined = "Rebase on main\n\nThen fix CI";
  const [went, now] = [boxOf("Rebase on main"), boxOf("Then fix CI")];

  expect(heldAhead(went, now, joined.length)).toEqual(boxOf(joined));
  expect(heldAhead(went, now, joined.length - 1)).toBeUndefined();
  expect(heldAhead(went, boxOf(" \n"), joined.length)).toEqual(went);
});
