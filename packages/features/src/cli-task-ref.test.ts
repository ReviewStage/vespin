import { describe, expect, it } from "vitest";
import { cliTaskRefOf } from "./cli-task-ref.js";

describe("cliTaskRefOf", () => {
  it("reads a key whose number no task can carry as no ref, so it never reaches the store", () => {
    expect(cliTaskRefOf("ACME-3000000000")).toBeUndefined();
  });
});
