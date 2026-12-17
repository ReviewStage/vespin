import { describe, expect, it } from "vitest";
import { taskHoldsEachWord, taskSearchWordsOf } from "./task-search.js";

const holds = (asked: string, name: string, repository: string | null = null) =>
  taskHoldsEachWord({ name, repository }, taskSearchWordsOf(asked) ?? []);

describe("taskHoldsEachWord", () => {
  it.each([
    ["task", "Tidy the tasks list", true],
    ["automation", "Automations page", true],
    ["fix", "Login fixes", true],
    ["Billing", "Billing", true],
    ["relay invitations", "Teammate invitations", true],
    ["ski", "Skill installs", false],
    ["ski", "Skip the intro", false],
    ["bill", "Billing", false],
    ["tasks", "One task", true],
    ["automations", "Automation runs", true],
    ["invites", "Invite a teammate", true],
    ["fixes", "Fix the login", true],
    ["skis", "Skill installs", false],
    ["bills", "Billing", false],
    ["as", "A new page", false],
    ["not", "Release notes", false],
    ["lin", "Trim lines", false],
    ["notes", "Note the release", true],
    ["box", "Mail boxes", true],
    ["matches", "Match the theme", true],
  ])("%s in %s: %s", (asked, name, found) => {
    expect(holds(asked, name, "acme/relay")).toBe(found);
  });
});
