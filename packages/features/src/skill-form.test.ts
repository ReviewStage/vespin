import { expect, it } from "vitest";
import { skillFileOfForm, skillFormOf, toggledSkillForm } from "./skill-form.js";

const EXPLICIT_ONLY =
  '---\nname: deploy\ndescription: "Deploys the app."\nlicense: MIT\ndisable-model-invocation: true # ask first\nuser-invocable: true\n---\n\nRun the deploy.\n';

it("a SKILL.md that turns off model invocation keeps that line untouched through the form", () => {
  expect(skillFileOfForm(skillFormOf(EXPLICIT_ONLY))).toBe(EXPLICIT_ONLY);
});

it("an older build's toggle still decides whether agents may pick the skill", () => {
  const toggled = toggledSkillForm(skillFormOf(EXPLICIT_ONLY));

  expect(toggled).toEqual({
    name: "deploy",
    description: "Deploys the app.",
    modelInvocable: false,
    instructions: "Run the deploy.",
    frontmatter: "license: MIT\nuser-invocable: true",
  });
  expect(skillFileOfForm(toggled)).toContain("\ndisable-model-invocation: true\n");
  expect(skillFileOfForm({ ...toggled, modelInvocable: true })).not.toContain(
    "disable-model-invocation",
  );
});
