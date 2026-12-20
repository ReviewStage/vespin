import { describe, expect, it } from "vitest";
import { managerAsk } from "./manager-greeting.js";

describe("managerAsk", () => {
  it("names the Manager in its chat's composer placeholder", () => {
    expect(managerAsk("Chief of Staff")).toBe(
      "Ask Chief of Staff to build a new feature, fix a bug, or something else",
    );
  });
});
