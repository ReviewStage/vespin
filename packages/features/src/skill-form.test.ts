import { expect, it } from "vitest";
import { skillFileOfForm, skillFormOf } from "./skill-form.js";

const EXPLICIT_ONLY =
  '---\nname: deploy\ndescription: "Deploys the app."\nlicense: MIT\ndisable-model-invocation: true # ask first\nuser-invocable: true\n---\n\nRun the deploy.\n';

it("a SKILL.md that turns off model invocation keeps that line untouched through the form", () => {
  expect(skillFileOfForm(skillFormOf(EXPLICIT_ONLY))).toBe(EXPLICIT_ONLY);
});
