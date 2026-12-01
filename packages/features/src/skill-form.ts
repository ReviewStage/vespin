/**
 * skill-form.ts -- a skill as Settings › Skills' Create skill form holds it, and the `SKILL.md` it is written as.
 *
 * A skill a member makes is its `SKILL.md` alone: a name, the description
 * agents route on, whether a model may load it on its own, and its
 * instructions in Markdown. The form says the first three in fields and
 * the instructions in an editor; any other frontmatter key a pasted
 * `SKILL.md` held (`allowed-tools`, `license`) is kept as written beside
 * them, unseen. "Use automatically" is each harness's own flag: Claude
 * Code's and Cursor's `disable-model-invocation: true` in the frontmatter,
 * and Codex's `allow_implicit_invocation`, which the launch writes from it
 * (`packages/service/src/agents/coder-host/native-skills.ts`).
 *
 * The description may be left empty: the skill is then described by its
 * instructions' first non-empty line, as Claude Code describes one that
 * declares none, so every harness, Codex's and Cursor's among them, which
 * require one, reads one.
 */

import { Schema as EffectSchema } from "effect";
import {
  frontmatterLinesWithout,
  readSkillFile,
  SKILL_FILE_BOUNDS,
  SKILL_FRONTMATTER,
  SKILL_KEY,
} from "./skill-file.js";

/** The bounds on a form's fields. */
const SKILL_FORM_BOUNDS = {
  /** The Agent Skills convention's longest description. */
  MAX_DESCRIPTION_CHARS: 1024,
  /** The other keys a pasted `SKILL.md` carries beside the form's, which fit in one. */
  MAX_FRONTMATTER_CHARS: SKILL_FILE_BOUNDS.MAX_FILE_BYTES,
} as const;

/** The frontmatter keys the form says itself, which the other keys never restate. */
const FORM_KEYS: ReadonlySet<string> = new Set([
  SKILL_KEY.NAME,
  SKILL_KEY.DESCRIPTION,
  SKILL_KEY.DISABLE_MODEL_INVOCATION,
]);

/** A skill as the form holds it. */
export const skillFormSchema = EffectSchema.Struct({
  name: EffectSchema.String.check(EffectSchema.isMaxLength(SKILL_FILE_BOUNDS.MAX_NAME_CHARS)),
  /** What it is for, which agents route on; its instructions' first line where empty. */
  description: EffectSchema.String.check(
    EffectSchema.isMaxLength(SKILL_FORM_BOUNDS.MAX_DESCRIPTION_CHARS),
  ),
  /** Whether an agent may use it on its own, rather than only when a member picks it. */
  modelInvocable: EffectSchema.Boolean,
  /** Its body, in Markdown. */
  instructions: EffectSchema.String.check(
    EffectSchema.isMaxLength(SKILL_FILE_BOUNDS.MAX_FILE_BYTES),
  ),
  /** Every other frontmatter key a pasted or installed `SKILL.md` held, as written; none where it held none. */
  frontmatter: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(SKILL_FORM_BOUNDS.MAX_FRONTMATTER_CHARS)),
  ),
});

export type SkillForm = typeof skillFormSchema.Type;

/** An empty form, as Create skill opens. */
export const EMPTY_SKILL_FORM: SkillForm = {
  name: "",
  description: "",
  modelInvocable: true,
  instructions: "",
};

/** The description a form's skill is written with: its own, else its instructions' first non-empty line, within the bound. */
function formDescription(form: Pick<SkillForm, "description" | "instructions">): string {
  const own = form.description.trim();
  const line = form.instructions.split(/\r?\n/u).find((each) => each.trim() !== "") ?? "";

  return (own === "" ? line.trim() : own).slice(0, SKILL_FORM_BOUNDS.MAX_DESCRIPTION_CHARS);
}

/**
 * A `SKILL.md` read into the form: its name (the fallback where it declares
 * none), description, flag, body, and every other key, each cut to the
 * form's bound, so a name or description past it stands for the member to
 * mend. A `SKILL.md` past its own bound is no skill's, which a caller
 * refuses first.
 */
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
    description: (read.keys.get(SKILL_KEY.DESCRIPTION)?.trim() ?? "").slice(
      0,
      SKILL_FORM_BOUNDS.MAX_DESCRIPTION_CHARS,
    ),
    modelInvocable:
      read.keys.get(SKILL_KEY.DISABLE_MODEL_INVOCATION)?.trim().toLowerCase() !== "true",
    instructions: read.body,
    ...(frontmatter === "" ? undefined : { frontmatter }),
  };
}

/**
 * The `SKILL.md` a form writes: its name, its description (`formDescription`)
 * as a double-quoted scalar, `disable-model-invocation: true` where an agent
 * may not use it on its own, then every other key as held, then its
 * instructions.
 */
export function skillFileOfForm(form: SkillForm): string {
  // Note that a line of three dashes would close the frontmatter early, so none is kept, while a blank line inside a block scalar is its words and stays.
  const kept = frontmatterLinesWithout((form.frontmatter ?? "").split(/\r?\n/u), FORM_KEYS)
    .filter((line) => !line.startsWith("---"))
    .join("\n")
    .trim();

  const other = kept === "" ? [] : [kept];

  const head = [
    `${SKILL_KEY.NAME}: ${form.name.trim()}`,
    // Note that a JSON string is a YAML double-quoted scalar, so any description reads back as written.
    `${SKILL_KEY.DESCRIPTION}: ${JSON.stringify(formDescription(form))}`,
    ...(form.modelInvocable ? [] : [`${SKILL_KEY.DISABLE_MODEL_INVOCATION}: true`]),
    ...other,
  ];

  return `---\n${head.join("\n")}\n---\n\n${form.instructions.trim()}\n`;
}
