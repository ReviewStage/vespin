import { Schema as EffectSchema } from "effect";
import {
  frontmatterLinesWithout,
  readSkillFile,
  SKILL_FILE_BOUNDS,
  SKILL_FRONTMATTER,
  SKILL_KEY,
  skillModelInvocable,
} from "./skill-file.js";

const MAX_PART_CHARS = SKILL_FILE_BOUNDS.MAX_FILE_BYTES;

export const FRONTMATTER_INVOCATION_API_VERSION = 34;

const FORM_KEYS: ReadonlySet<string> = new Set([SKILL_KEY.NAME, SKILL_KEY.DESCRIPTION]);

const TOGGLED_FORM_KEYS: ReadonlySet<string> = new Set([
  ...FORM_KEYS,
  SKILL_KEY.DISABLE_MODEL_INVOCATION,
]);

export const skillFormSchema = EffectSchema.Struct({
  name: EffectSchema.String.check(EffectSchema.isMaxLength(SKILL_FILE_BOUNDS.MAX_NAME_CHARS)),
  description: EffectSchema.String.check(EffectSchema.isMaxLength(MAX_PART_CHARS)),
  modelInvocable: EffectSchema.optionalKey(EffectSchema.Boolean),
  instructions: EffectSchema.String.check(
    EffectSchema.isMaxLength(SKILL_FILE_BOUNDS.MAX_FILE_BYTES),
  ),
  frontmatter: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(MAX_PART_CHARS)),
  ),
});

export type SkillForm = typeof skillFormSchema.Type;

export const EMPTY_SKILL_FORM: SkillForm = {
  name: "",
  description: "",
  instructions: "",
};

function formDescription(form: Pick<SkillForm, "description" | "instructions">): string {
  const own = form.description.trim();
  const line = form.instructions.split(/\r?\n/u).find((each) => each.trim() !== "") ?? "";

  return own === "" ? line.trim() : own;
}

export function skillFormOf(text: string, fallbackName = ""): SkillForm {
  const unmarked = text.replace(/^\uFEFF/u, "");
  const read = readSkillFile(unmarked);

  const name = (own: string | undefined) =>
    (own?.trim() || fallbackName).slice(0, SKILL_FILE_BOUNDS.MAX_NAME_CHARS);

  if (read === undefined) {
    return { ...EMPTY_SKILL_FORM, name: name(undefined), instructions: unmarked.trim() };
  }

  const fenced = SKILL_FRONTMATTER.exec(unmarked);
  const lines = (fenced?.[1] ?? "").split(/\r?\n/u);
  const frontmatter = frontmatterLinesWithout(lines, FORM_KEYS).join("\n").trim();

  return {
    name: name(read.keys.get(SKILL_KEY.NAME)),
    description: read.keys.get(SKILL_KEY.DESCRIPTION)?.trim() ?? "",
    instructions: read.body,
    ...(frontmatter === "" ? undefined : { frontmatter }),
  };
}

export function toggledSkillForm({ frontmatter = "", ...form }: SkillForm): SkillForm {
  const kept = frontmatterLinesWithout(frontmatter.split(/\r?\n/u), TOGGLED_FORM_KEYS)
    .join("\n")
    .trim();

  return {
    ...form,
    modelInvocable: skillModelInvocable(`---\n${frontmatter}\n---\n`),
    ...(kept === "" ? undefined : { frontmatter: kept }),
  };
}

export function skillFileOfForm(form: SkillForm): string {
  const written = form.modelInvocable === undefined ? FORM_KEYS : TOGGLED_FORM_KEYS;

  const kept = frontmatterLinesWithout((form.frontmatter ?? "").split(/\r?\n/u), written)
    .filter((line) => !line.startsWith("---"))
    .join("\n")
    .trim();

  const other = kept === "" ? [] : [kept];

  const head = [
    `${SKILL_KEY.NAME}: ${form.name.trim()}`,
    `${SKILL_KEY.DESCRIPTION}: ${JSON.stringify(formDescription(form))}`,
    ...(form.modelInvocable === false ? [`${SKILL_KEY.DISABLE_MODEL_INVOCATION}: true`] : []),
    ...other,
  ];

  return `---\n${head.join("\n")}\n---\n\n${form.instructions.trim()}\n`;
}
