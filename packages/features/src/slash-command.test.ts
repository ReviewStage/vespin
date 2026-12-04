import { describe, expect, it } from "vitest";
import { skillsBesideCommands } from "./slash-command.js";

describe("skillsBesideCommands", () => {
  it("leaves out a skill named as a command the box runs, which a leading /name would run", () => {
    const skills = [{ name: "clear" }, { name: "release-notes" }];

    expect(skillsBesideCommands(skills, { model: false, session: true, goal: false })).toEqual([
      { name: "release-notes" },
    ]);
  });
});
