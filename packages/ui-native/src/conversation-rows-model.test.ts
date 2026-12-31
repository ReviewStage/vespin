import { expect, it } from "vitest";
import { entryHeard, previewOf, threadHeard } from "./conversation-rows-model.js";

it("reads a closed entry's words with who wrote it and when", () => {
  const heard = entryHeard({
    by: "dana",
    bot: false,
    standing: undefined,
    preview: previewOf("Merging once the **expiry fix** lands."),
    ago: "now",
    reactions: [],
  });

  expect(heard).toEqual({
    label: "dana",
    value: [false, undefined, "Merging once the expiry fix lands.", "now"],
  });
});

it("reads a closed thread's first comment after its author", () => {
  const heard = threadHeard({
    where: "src/invites/expiry.ts 14",
    states: [],
    count: 2,
    by: "charleslpan",
    preview: previewOf("This reads `Date.now()` twice."),
  });

  expect(heard).toEqual({
    label: "src/invites/expiry.ts 14",
    value: ["2 comments", "charleslpan", "This reads Date.now() twice."],
  });
});
