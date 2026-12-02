/**
 * skill-form-model.ts -- Settings › Skills' Create skill form judged without drawing, on the desktop, the web, and the iOS app alike: whether its source box may Fill, what a paste into the empty Instructions fills in, whom it creates for, whether the form may be sent, what it says of a name off the rule, of files a draft left out or a save drops, and what each draft's wait or failure says.
 *
 * The form opens empty for a new skill, or filled from an installed
 * skill's `SKILL.md` to edit it (`skill-form.ts`). The box at its head
 * takes a GitHub source, a repository, a link to one of its folders or
 * files, or an `npx skills add` line, and Fill asks the service to draft
 * it, which answers one skill's form or the skills there to choose one
 * from. Instructions going from empty to a pasted `SKILL.md` fill every
 * field from its frontmatter at once; the rule reads one change of the
 * field, so typing never trips it.
 */

import {
  type InstalledSkillContent,
  type InstalledSkillDraftChoice,
  type InstalledSkillSummary,
  SKILL_DRAFT_KIND,
  SKILL_PASTE_KIND,
} from "./installed-skill-route-wire.js";
import {
  INSTALLED_SKILL_CALL_FAILURE,
  type InstalledSkillDraftView,
} from "./installed-skill-view.js";
import {
  INSTALLED_SKILL_MAIN_FILE,
  INSTALLED_SKILL_SCOPE,
  type InstalledSkillScope,
} from "./installed-skill-wire.js";
import { readSkillFile, SKILL_NAME_RULE } from "./skill-file.js";
import { type SkillForm, skillFormOf } from "./skill-form.js";
import { parseSkillPaste } from "./skill-paste.js";
import { everyoneIn, failureLine, SKILLS_LINE } from "./skills-settings-words.js";
import { readFailedWords } from "./words.js";
import type { Workspace } from "./workspace-wire.js";

/** What a change to Instructions asks of the form. */
export const INSTRUCTIONS_CHANGE = {
  /** Nothing beyond holding the words. */
  TYPED: "typed",
  /** A `SKILL.md` pasted, read into every field at once. */
  SKILL_FILE: "skill-file",
} as const;

export type InstructionsChange =
  | { readonly kind: typeof INSTRUCTIONS_CHANGE.TYPED }
  | { readonly kind: typeof INSTRUCTIONS_CHANGE.SKILL_FILE; readonly form: SkillForm };

const TYPED = { kind: INSTRUCTIONS_CHANGE.TYPED } as const;

/**
 * What Instructions changing from `before` to `after` asks, the form as it
 * stands beside it: a paste into it while empty of a `SKILL.md` that opens
 * on frontmatter fills the form, keeping a name or description the member
 * already gave where the file declares none; anything else, and anything
 * into words already there, is typed.
 */
export function instructionsChange(
  form: SkillForm,
  before: string,
  after: string,
): InstructionsChange {
  if (before.trim() !== "" || after.trim() === "") return TYPED;
  const paste = parseSkillPaste(after);

  if (paste.kind !== SKILL_PASTE_KIND.TEXT || readSkillFile(paste.markdown) === undefined) {
    return TYPED;
  }

  return {
    kind: INSTRUCTIONS_CHANGE.SKILL_FILE,
    form: filledFrom(form, skillFormOf(paste.markdown)),
  };
}

/** Whether the source box holds what Fill drafts: a GitHub repository, a link to one of its folders or files, or an `npx skills add` line naming one. */
export function fillable(source: string): boolean {
  return parseSkillPaste(source).kind === SKILL_PASTE_KIND.SOURCE;
}

/** A draft laid over the form: every field the draft says, a name or description it leaves empty kept as the member gave it. */
export function filledFrom(form: SkillForm, draft: SkillForm): SkillForm {
  return {
    ...draft,
    name: draft.name === "" ? form.name : draft.name,
    description: draft.description === "" ? form.description : draft.description,
  };
}

/** Whether the name keeps the rule: lowercase words joined by single hyphens. */
function nameKeepsRule(form: Pick<SkillForm, "name">): boolean {
  return SKILL_NAME_RULE.test(form.name.trim());
}

/** What Name says under it: the rule, once a name is given that breaks it; nothing while it is empty or kept. */
export function nameProblem(form: Pick<SkillForm, "name">): string | undefined {
  return form.name.trim() === "" || nameKeepsRule(form) ? undefined : SKILLS_LINE.NAME_HINT;
}

/** Whether the form may be sent: a name by the rule and some instructions. */
export function formSendable(form: SkillForm): boolean {
  return nameKeepsRule(form) && form.instructions.trim() !== "";
}

/** The form trimmed as it is sent. */
export function sentForm(form: SkillForm): SkillForm {
  return {
    ...form,
    name: form.name.trim(),
    description: form.description.trim(),
    instructions: form.instructions.trim(),
  };
}

/** The scopes the form offers: the account's own, and the workspace's to any member outside a personal workspace. */
export function installScopes(
  workspace: Workspace,
): readonly { readonly value: InstalledSkillScope; readonly label: string }[] {
  const mine = { value: INSTALLED_SKILL_SCOPE.PERSONAL, label: SKILLS_LINE.ONLY_YOU };

  if (workspace.personal === true) return [mine];

  return [mine, { value: INSTALLED_SKILL_SCOPE.WORKSPACE, label: everyoneIn(workspace) }];
}

/** What the form says of the files a draft left out, which no skill made here keeps; nothing where it left none. */
export function leftOutLine(leftOut: number): string | undefined {
  return leftOut === 0 ? undefined : SKILLS_LINE.LEFT_OUT;
}

/**
 * An installed skill read into the form to edit, every field from the one
 * `SKILL.md` read, so a save never pairs words from that read with a name
 * or description from an older list; the list's only where the file
 * declares none, as a skill installed from a folder may not.
 */
export function formOfInstalled(
  skill: Pick<InstalledSkillSummary, "name" | "description">,
  content: Pick<InstalledSkillContent, "skillFile">,
): SkillForm {
  const read = skillFormOf(content.skillFile, skill.name);

  return read.description === "" ? { ...read, description: skill.description } : read;
}

/** What editing says of the files beside the skill's `SKILL.md`, which saving drops; nothing where it holds none. */
export function dropsLine(content: Pick<InstalledSkillContent, "files">): string | undefined {
  const others = content.files.filter((file) => file.path !== INSTALLED_SKILL_MAIN_FILE).length;

  if (others === 0) return undefined;

  return `Saving keeps ${INSTALLED_SKILL_MAIN_FILE} alone; its ${others === 1 ? "other file is" : `${others} other files are`} removed.`;
}

/** Where a draft of a pasted source stands, as the form draws it. */
export const DRAFT_STATE = {
  READING: "reading",
  FAILED: "failed",
  CHOOSE: "choose",
  FILLED: "filled",
} as const;

export type DraftState =
  | { readonly kind: typeof DRAFT_STATE.READING; readonly line: string }
  | { readonly kind: typeof DRAFT_STATE.FAILED; readonly line: string; readonly retries: boolean }
  | {
      readonly kind: typeof DRAFT_STATE.CHOOSE;
      readonly source: string;
      readonly skills: readonly InstalledSkillDraftChoice[];
    }
  | {
      readonly kind: typeof DRAFT_STATE.FILLED;
      readonly form: SkillForm;
      readonly leftOut: number;
    };

/** The failures of a draft that asking again may get past: the service was not reached, or GitHub did not answer. */
const RETRYABLE: ReadonlySet<string> = new Set([
  INSTALLED_SKILL_CALL_FAILURE.UNANSWERED,
  INSTALLED_SKILL_CALL_FAILURE.GITHUB_UNANSWERED,
]);

/** A draft's answer, or its wait, as the form draws it. */
export function draftState(view: InstalledSkillDraftView | undefined): DraftState {
  if (view === undefined) return { kind: DRAFT_STATE.READING, line: SKILLS_LINE.READING };

  if ("failure" in view) {
    const line =
      view.failure === INSTALLED_SKILL_CALL_FAILURE.UNANSWERED
        ? readFailedWords("that paste")
        : failureLine(view);

    return { kind: DRAFT_STATE.FAILED, line, retries: RETRYABLE.has(view.failure) };
  }

  switch (view.kind) {
    case SKILL_DRAFT_KIND.DRAFT:
      return { kind: DRAFT_STATE.FILLED, form: view.form, leftOut: view.leftOut };
    case SKILL_DRAFT_KIND.CHOOSE:
      return view.skills.length === 0
        ? {
            kind: DRAFT_STATE.FAILED,
            line: `No skills found in ${view.owner}/${view.repo}.`,
            retries: false,
          }
        : { kind: DRAFT_STATE.CHOOSE, source: `${view.owner}/${view.repo}`, skills: view.skills };
    case SKILL_DRAFT_KIND.UNSUPPORTED:
      return { kind: DRAFT_STATE.FAILED, line: SKILLS_LINE.UNSUPPORTED, retries: false };
  }
}
