import { expect, test } from "vitest";
import { rawTextBlocks, rawVersionBlocks } from "./raw-text.js";

test("the raw view holds the stored text, then each ask with whom it is addressed to", () => {
  const ask = {
    type: "decide",
    options: [{ label: "Both", detail: "The sender, or any admin." }],
    recommended: "Both",
    status: "open",
  } as const;

  expect(
    rawTextBlocks({
      text: "See [@Teammate invitations](https://vespin.dev/acme/task/42).",
      asks: [{ ask, addressedTo: { userId: "user-1", name: "Ada" } }, {}],
    }),
  ).toEqual([
    { title: "Text", text: "See [@Teammate invitations](https://vespin.dev/acme/task/42)." },
    {
      title: "Ask",
      text: JSON.stringify({ addressedTo: { userId: "user-1", name: "Ada" }, ask }, null, 2),
    },
  ]);
});

test("earlier versions arrive newest first and are numbered from the original", () => {
  expect(
    rawVersionBlocks([
      { text: "second", writtenAt: 2 },
      { text: "first", writtenAt: 1 },
    ]),
  ).toEqual([
    { title: "Version 2", text: "second" },
    { title: "Version 1", text: "first" },
  ]);
});
