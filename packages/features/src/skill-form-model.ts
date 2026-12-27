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
import { everyoneIn, failureLine, noSkillsIn, SKILLS_LINE } from "./skills-settings-words.js";
import { readFailedWords } from "./words.js";
import type { Workspace } from "./workspace-wire.js";

export const INSTRUCTIONS_CHANGE = {
  TYPED: "typed",
  SKILL_FILE: "skill-file",
} as const;

export type InstructionsChange =
  | { readonly kind: typeof INSTRUCTIONS_CHANGE.TYPED }
  | { readonly kind: typeof INSTRUCTIONS_CHANGE.SKILL_FILE; readonly form: SkillForm };

const TYPED = { kind: INSTRUCTIONS_CHANGE.TYPED } as const;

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

export function fillable(source: string): boolean {
  return parseSkillPaste(source).kind === SKILL_PASTE_KIND.SOURCE;
}

export function filledFrom(form: SkillForm, draft: SkillForm): SkillForm {
  return {
    ...draft,
    name: draft.name === "" ? form.name : draft.name,
    description: draft.description === "" ? form.description : draft.description,
  };
}

function nameKeepsRule(form: Pick<SkillForm, "name">): boolean {
  return SKILL_NAME_RULE.test(form.name.trim());
}

export function nameProblem(form: Pick<SkillForm, "name">): string | undefined {
  return form.name.trim() === "" || nameKeepsRule(form) ? undefined : SKILLS_LINE.NAME_HINT;
}

export function formSendable(form: SkillForm): boolean {
  return nameKeepsRule(form) && form.instructions.trim() !== "";
}

export function sentForm(form: SkillForm): SkillForm {
  return {
    ...form,
    name: form.name.trim(),
    description: form.description.trim(),
    instructions: form.instructions.trim(),
  };
}

export function installScopes(
  workspace: Workspace,
): readonly { readonly value: InstalledSkillScope; readonly label: string }[] {
  const mine = { value: INSTALLED_SKILL_SCOPE.PERSONAL, label: SKILLS_LINE.ONLY_YOU };

  if (workspace.personal === true) return [mine];

  return [mine, { value: INSTALLED_SKILL_SCOPE.WORKSPACE, label: everyoneIn(workspace) }];
}

export function startingScope(workspace: Pick<Workspace, "personal">): InstalledSkillScope {
  return workspace.personal === true
    ? INSTALLED_SKILL_SCOPE.PERSONAL
    : INSTALLED_SKILL_SCOPE.WORKSPACE;
}

export function leftOutLine(leftOut: number): string | undefined {
  return leftOut === 0 ? undefined : SKILLS_LINE.LEFT_OUT;
}

export function formOfInstalled(
  skill: Pick<InstalledSkillSummary, "name" | "description">,
  content: Pick<InstalledSkillContent, "skillFile">,
): SkillForm {
  const read = skillFormOf(content.skillFile, skill.name);

  return read.description === "" ? { ...read, description: skill.description } : read;
}

export function dropsLine(content: Pick<InstalledSkillContent, "files">): string | undefined {
  const others = content.files.filter((file) => file.path !== INSTALLED_SKILL_MAIN_FILE).length;

  if (others === 0) return undefined;

  return `Saving keeps ${INSTALLED_SKILL_MAIN_FILE} alone; its ${others === 1 ? "other file is" : `${others} other files are`} removed.`;
}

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

const RETRYABLE: ReadonlySet<string> = new Set([
  INSTALLED_SKILL_CALL_FAILURE.UNANSWERED,
  INSTALLED_SKILL_CALL_FAILURE.GITHUB_UNANSWERED,
]);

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
            line: noSkillsIn(view.owner, view.repo),
            retries: false,
          }
        : { kind: DRAFT_STATE.CHOOSE, source: `${view.owner}/${view.repo}`, skills: view.skills };
    case SKILL_DRAFT_KIND.UNSUPPORTED:
      return { kind: DRAFT_STATE.FAILED, line: SKILLS_LINE.UNSUPPORTED, retries: false };
  }
}
