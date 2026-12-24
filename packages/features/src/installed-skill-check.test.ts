import { expect, it } from "vitest";
import { skillHead, skillRefusal } from "./installed-skill-check.js";
import { INSTALLED_SKILL_MAIN_FILE, INSTALLED_SKILL_REFUSAL } from "./installed-skill-wire.js";

function refusalOf(body: string) {
  const markdown = `---\nname: maps\ndescription: Looks up places.\n---\n\n${body}\n`;

  return skillRefusal(skillHead(markdown, ""), [
    { path: INSTALLED_SKILL_MAIN_FILE, bytes: new TextEncoder().encode(markdown) },
  ]);
}

it("a skill holding a provider's key is refused, and one whose example code reads its key from the environment installs", () => {
  expect(refusalOf(`key: AIza${"x".repeat(35)}`)).toBe(INSTALLED_SKILL_REFUSAL.CREDENTIAL);
  expect(refusalOf("api_key = process.env.API_KEY")).toBeUndefined();
});
