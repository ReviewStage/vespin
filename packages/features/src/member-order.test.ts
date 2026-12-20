import { describe, expect, it } from "vitest";
import { readerLast } from "./member-order.js";

describe("readerLast", () => {
  it("lists teammates by name and the reader after them", () => {
    const members = [
      { userId: "ada", name: "Ada Lovelace" },
      { userId: "grace", name: "Grace Hopper" },
      { userId: "alan", name: "Alan Turing" },
    ];

    expect(readerLast(members, "ada").map((member) => member.userId)).toEqual([
      "alan",
      "grace",
      "ada",
    ]);
  });
});
