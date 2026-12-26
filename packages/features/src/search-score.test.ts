import { expect, test } from "vitest";
import { type RankedRow, ROW_SEARCH } from "./search-score.js";

interface Row extends RankedRow {
  readonly label: string;
  readonly keywords: readonly string[];
}

const ROWS: readonly Row[] = [
  { label: "Dark mode", keywords: ["Theme"] },
  { label: "Color theme", keywords: [] },
  { label: "Theme", keywords: [] },
  { label: "Themed tints", keywords: [] },
];

function listed(query: string): readonly string[] {
  return ROW_SEARCH.ranked(ROWS, query, ({ label, keywords }) => ({ label, keywords })).map(
    (row) => row.label,
  );
}

test("a name typed whole or begun ranks above a word within it, and that above a row found by its terms", () => {
  expect(listed("theme")).toEqual(["Theme", "Themed tints", "Color theme", "Dark mode"]);
});

test("letters typed in order do not find a row: thm is not Theme", () => {
  expect(listed("thm")).toEqual([]);
});

test("a section's rows stay together, led by the section whose row ranks first", () => {
  const rows = [
    { label: "Fast model", section: "Anthropic" },
    { label: "Model", section: "OpenAI" },
    { label: "Model two", section: "Anthropic" },
  ];

  expect(
    ROW_SEARCH.ranked(rows, "model", ({ label, section }) => ({ label, keywords: [section] })).map(
      (row) => row.label,
    ),
  ).toEqual(["Model", "Model two", "Fast model"]);
});
