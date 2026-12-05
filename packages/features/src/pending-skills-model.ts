import { looksLikeCredential } from "./credential-shape.js";
import { skillHead, skillRefusal } from "./installed-skill-check.js";
import type { InstalledSkillSummary } from "./installed-skill-route-wire.js";
import {
  INSTALLED_SKILL_MAIN_FILE,
  INSTALLED_SKILL_SCOPE,
  INSTALLED_SKILL_SOURCE,
  type InstalledSkillScope,
} from "./installed-skill-wire.js";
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

export interface PendingSkill {
  readonly key: string;
  readonly accountId: string;
  readonly workspaceId: string | undefined;
  readonly scope: InstalledSkillScope;
  readonly name: string;
  readonly description: string;
  readonly at: number;
  readonly skillId?: string | undefined;
}

const rowsOf = new WeakMap<PendingSkill, InstalledSkillSummary>();

const pendingRows = new WeakSet<InstalledSkillSummary>();

function rowOf(skill: PendingSkill): InstalledSkillSummary {
  const made = rowsOf.get(skill);

  if (made !== undefined) return made;

  const row: InstalledSkillSummary = {
    id: skill.key,
    scope: skill.scope,
    name: skill.name,
    description: skill.description,
    userInvocable: true,
    source: { type: INSTALLED_SKILL_SOURCE.TEXT },
    enabled: true,
    ...(skill.workspaceId === undefined ? undefined : { workspaceId: skill.workspaceId }),
    installedBy: null,
    manageable: false,
    createdAt: skill.at,
    updatedAt: skill.at,
  };

  rowsOf.set(skill, row);
  pendingRows.add(row);

  return row;
}

export function isPendingSkill(skill: InstalledSkillSummary): boolean {
  return pendingRows.has(skill);
}

export function pendingSkillAsked(
  pending: readonly PendingSkill[],
  skill: PendingSkill,
): readonly PendingSkill[] {
  return [...pending.filter((each) => each.key !== skill.key), skill];
}

export function pendingSkillMade(
  pending: readonly PendingSkill[],
  key: string,
  skillId: string,
): readonly PendingSkill[] {
  return pending.map((each) => (each.key === key ? { ...each, skillId } : each));
}

export function pendingSkillLetGo(
  pending: readonly PendingSkill[],
  key: string,
): readonly PendingSkill[] {
  return pending.filter((each) => each.key !== key);
}

export interface SkillsWithPending {
  readonly skills: readonly InstalledSkillSummary[];
  readonly carried: readonly PendingSkill[];
}

function carries(skills: readonly InstalledSkillSummary[], pending: PendingSkill): boolean {
  return skills.some((skill) =>
    pending.skillId === undefined
      ? skill.scope === pending.scope && skill.name === pending.name
      : skill.id === pending.skillId,
  );
}

export interface PendingSkillsReader {
  readonly accountId: string;
  readonly workspaceId: string;
}

export function skillsWithPending(
  skills: readonly InstalledSkillSummary[],
  pending: readonly PendingSkill[],
  reader: PendingSkillsReader,
): SkillsWithPending {
  const mine = pending.filter(
    (each) =>
      each.accountId === reader.accountId &&
      (each.scope === INSTALLED_SKILL_SCOPE.PERSONAL || each.workspaceId === reader.workspaceId),
  );

  if (mine.length === 0) return { skills, carried: [] };
  const carried = mine.filter((each) => carries(skills, each));
  const standing = mine.filter((each) => !carried.includes(each));

  return {
    skills: standing.length === 0 ? skills : [...skills, ...standing.map(rowOf)],
    carried,
  };
}
