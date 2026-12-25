import { insideCode } from "./mention-link.js";
import { PRODUCT_NAME } from "./product-name.js";
import { skillWord } from "./skill-word.js";
import { TASK_FILE_REFUSAL, type TaskFileRefusal, type TaskSkill } from "./task-wire.js";
import type { TasksSkillsAnswer } from "./tasks-view.js";
import { loadingWords, noMatchWords, noneYetWords, TERM } from "./words.js";

export type SkillOption = TaskSkill;

export type SkillsRead = { readonly skills: readonly SkillOption[] } | { readonly unread: string };

export const SKILL_LIST_NOTE = {
  READING: loadingWords("skills"),
  NONE: noneYetWords(TERM.SKILL),
  NO_MATCH: noMatchWords(TERM.SKILL),
} as const;

const SKILLS_REFUSAL_LINE = {
  [TASK_FILE_REFUSAL.NO_REPOSITORY]: "This task has no repository.",
  [TASK_FILE_REFUSAL.NOT_REACHABLE]: `${PRODUCT_NAME}'s GitHub App no longer reaches this task's repository.`,
  [TASK_FILE_REFUSAL.UNAVAILABLE]: "Couldn't load skills from GitHub.",
  [TASK_FILE_REFUSAL.SECRET]: "Couldn't load this repository's skills.",
  [TASK_FILE_REFUSAL.MISSING]: "Couldn't load this repository's skills.",
  [TASK_FILE_REFUSAL.NOT_TEXT]: "Couldn't load this repository's skills.",
} as const satisfies Record<TaskFileRefusal, string>;

export const SKILLS_UNANSWERED = SKILLS_REFUSAL_LINE[TASK_FILE_REFUSAL.UNAVAILABLE];

export function skillsReadOf(answer: TasksSkillsAnswer): SkillsRead {
  if ("skills" in answer) return { skills: answer.skills.skills };

  if (!("refusal" in answer)) return { unread: SKILLS_UNANSWERED };

  return { unread: SKILLS_REFUSAL_LINE[answer.refusal] };
}

export interface SkillMention {
  readonly start: number;
  readonly query: string;
}

export interface TextRange {
  readonly start: number;
  readonly end: number;
}

const SLASH = "/";

const NAME_CHARACTER = /[A-Za-z0-9-]/u;

const SPACE = /\s/u;

const SENTENCE_PUNCTUATION = /[.,;:!?]/u;

function slashStartsWord(text: string, at: number): boolean {
  if (text[at] !== SLASH) return false;
  const before = text[at - 1];

  return before === undefined || SPACE.test(before);
}

function startsWord(text: string, at: number): boolean {
  return slashStartsWord(text, at) && !insideCode(text, at);
}

export function holdsSlashWord(text: string): boolean {
  for (let at = text.indexOf(SLASH); at !== -1; at = text.indexOf(SLASH, at + 1)) {
    if (startsWord(text, at)) return true;
  }

  return false;
}

export function mentionAt(text: string, caret: number): SkillMention | undefined {
  let at = caret;

  while (at > 0 && NAME_CHARACTER.test(text[at - 1] ?? "")) at -= 1;
  const start = at - 1;

  if (start < 0 || !startsWord(text, start)) return undefined;

  return { start, query: text.slice(at, caret) };
}

export function matchingSkills(
  skills: readonly SkillOption[],
  query: string,
): readonly SkillOption[] {
  const asked = query.toLowerCase();
  const starts = skills.filter((skill) => skill.name.startsWith(asked));

  const holds = skills.filter(
    (skill) => !skill.name.startsWith(asked) && skill.name.includes(asked),
  );

  const describes = skills.filter(
    (skill) => !skill.name.includes(asked) && skill.description.toLowerCase().includes(asked),
  );

  return [...starts, ...holds, ...describes];
}

interface OfferedSkill {
  readonly name: string;
  readonly word: string;
  readonly detail: string;
}

export interface SkillOffer {
  readonly skills: readonly OfferedSkill[];
  readonly empty: string | undefined;
}

export function skillOffer(read: SkillsRead | undefined, query: string): SkillOffer {
  if (read === undefined) return { skills: [], empty: SKILL_LIST_NOTE.READING };

  if ("unread" in read) return { skills: [], empty: read.unread };

  if (read.skills.length === 0) return { skills: [], empty: SKILL_LIST_NOTE.NONE };
  const found = matchingSkills(read.skills, query);

  return {
    skills: found.map((skill) => ({
      name: skill.name,
      word: skillWord(skill.name),
      detail: skill.description,
    })),
    empty: found.length === 0 ? SKILL_LIST_NOTE.NO_MATCH : undefined,
  };
}

export function skillTokens(text: string, names: ReadonlySet<string>): readonly TextRange[] {
  if (names.size === 0) return [];
  const tokens: TextRange[] = [];

  for (let at = text.indexOf(SLASH); at !== -1; at = text.indexOf(SLASH, at + 1)) {
    if (!slashStartsWord(text, at)) continue;
    let end = at + 1;

    while (end < text.length && NAME_CHARACTER.test(text[end] ?? "")) end += 1;
    let after = end;

    while (after < text.length && SENTENCE_PUNCTUATION.test(text[after] ?? "")) after += 1;
    const next = text[after];

    if (next !== undefined && !SPACE.test(next)) continue;

    if (names.has(text.slice(at + 1, end)) && !insideCode(text, at)) {
      tokens.push({ start: at, end });
    }
  }

  return tokens;
}

export function leadingCommandToken(
  text: string,
  names: ReadonlySet<string>,
): TextRange | undefined {
  if (names.size === 0) return undefined;
  const at = text.search(/\S/u);

  if (at === -1 || !slashStartsWord(text, at)) return undefined;
  let end = at + 1;

  while (end < text.length && NAME_CHARACTER.test(text[end] ?? "")) end += 1;
  const next = text[end];

  if (next !== undefined && !SPACE.test(next)) return undefined;

  return names.has(text.slice(at + 1, end)) && !insideCode(text, at)
    ? { start: at, end }
    : undefined;
}
