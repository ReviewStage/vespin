import { describe, expect, it } from "vitest";
import { readFailed } from "./read-failed.js";

describe("readFailed", () => {
  it.each([
    {
      case: "query error with no data",
      query: { isError: true, data: undefined },
      expected: true,
    },
    {
      case: "query error with data",
      query: { isError: true, data: { items: [] } },
      expected: true,
    },
    {
      case: "answer carrying a failure",
      query: { isError: false, data: { failure: "unanswered" } },
      expected: true,
    },
    {
      case: "answer without a failure",
      query: { isError: false, data: { items: [] } },
      expected: false,
    },
    {
      case: "pending query with undefined data",
      query: { isError: false, data: undefined },
      expected: false,
    },
    {
      case: "null data with no query error",
      query: { isError: false, data: null },
      expected: false,
    },
  ])("$case: $expected", ({ query, expected }) => {
    expect(readFailed(query)).toBe(expected);
  });
});
