import { looksLikeCredential } from "./credential-shape.js";
import { skillHead, skillRefusal } from "./installed-skill-check.js";
import { INSTALLED_SKILL_MAIN_FILE } from "./installed-skill-wire.js";
import { type SkillForm, skillFileOfForm } from "./skill-form.js";

export const PENDING_SKILL_LINE = "Saving…";

export interface SkillListFields {
  readonly name: string;
  readonly description: string;
  readonly userInvocable: boolean;
}

export function skillListFields(form: SkillForm): SkillListFields {
  const { name, description, userInvocable } = skillHead(skillFileOfForm(form), "");

  return { name, description, userInvocable };
}

export function skillDrawsAtOnce(form: SkillForm): boolean {
  const file = skillFileOfForm(form);
  const { name, description } = skillListFields(form);

  return (
    !looksLikeCredential(`${name}\n${description}`) &&
    skillRefusal(skillHead(file, ""), [
      { path: INSTALLED_SKILL_MAIN_FILE, bytes: new TextEncoder().encode(file) },
    ]) === undefined
  );
}
