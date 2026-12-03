/**
 * pending-skills-model.ts -- a new skill still on its way, as a skills list draws it: a row of its own, Saving…, its name and description alone, sorted by name as the skill it becomes is, until the list carries the skill the service made.
 *
 * The service mints a skill's id as it makes it, so a client cannot draw the
 * skill under its own id before the service answers. Each client holds the
 * skills it asked for (the panel's `pending-skills.ts`, the iOS app's
 * `pending-skills.ts`) in memory alone, never on disk, and draws them through
 * this one model. A pending skill's row stands under the create's key with
 * nothing to open, edit or delete, and is left out in the very read that
 * carries the skill it became, by its id once the service answered or by its
 * scope and name, which no two skills share, before that, so the new row
 * takes its slot rather than standing beside it. Each is the account's that
 * asked, and drawn for that account alone, so another signed in on the same
 * device never sees it.
 *
 * Only a form whose list fields pass the checks the service makes of them is
 * drawn early (`skillDrawsAtOnce`), as the host draws a skill's save, so words
 * shaped like a credential never stand before the service has read them.
 */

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

/** What a pending skill's row says in its source line's place. */
export const PENDING_SKILL_LINE = "Saving…";

/** A skill's list fields as the service reads them off the `SKILL.md` its form writes. */
export interface SkillListFields {
  readonly name: string;
  readonly description: string;
  readonly userInvocable: boolean;
}

/** The list fields of the skill `form` writes, as the service reads them. */
export function skillListFields(form: SkillForm): SkillListFields {
  const { name, description, userInvocable } = skillHead(skillFileOfForm(form), "");

  return { name, description, userInvocable };
}

/**
 * Whether a form may be drawn before the service answers: its `SKILL.md`
 * passes the checks the service makes of it (`skillRefusal`), and the fields
 * drawn look like no credential (`looksLikeCredential`). Note that what is
 * drawn goes out to the windows before the service answers, so words that
 * may be a credential wait on it, even where it would refuse the write for
 * another reason, such as a name another skill holds.
 */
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

/** A skill asked for and not yet carried by the list. */
export interface PendingSkill {
  /** The create's own key, which its row is known by until the skill it made lands. */
  readonly key: string;
  /** The account that asked, whose lists alone draw it. */
  readonly accountId: string;
  /** The workspace a workspace skill was made in; none for a personal one, which every workspace's list holds. */
  readonly workspaceId: string | undefined;
  readonly scope: InstalledSkillScope;
  readonly name: string;
  readonly description: string;
  /** When it was asked, in epoch milliseconds. */
  readonly at: number;
  /** The skill the service made, once it answered. */
  readonly skillId?: string | undefined;
}

/** Each pending skill's row, the very object every read, so a row can be told one by itself. */
const rowsOf = new WeakMap<PendingSkill, InstalledSkillSummary>();

/** Every row drawn for a pending skill. */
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

/** Whether `skill` is the row of a skill still on its way, which opens nothing and offers nothing until the skill it becomes lands. */
export function isPendingSkill(skill: InstalledSkillSummary): boolean {
  return pendingRows.has(skill);
}

/** `pending` with `skill` asked under its key, in the place of any asked before under it. */
export function pendingSkillAsked(
  pending: readonly PendingSkill[],
  skill: PendingSkill,
): readonly PendingSkill[] {
  return [...pending.filter((each) => each.key !== skill.key), skill];
}

/** `pending` with the skill the service made for `key`. */
export function pendingSkillMade(
  pending: readonly PendingSkill[],
  key: string,
  skillId: string,
): readonly PendingSkill[] {
  return pending.map((each) => (each.key === key ? { ...each, skillId } : each));
}

/** `pending` without the skill asked under `key`. */
export function pendingSkillLetGo(
  pending: readonly PendingSkill[],
  key: string,
): readonly PendingSkill[] {
  return pending.filter((each) => each.key !== key);
}

/** What a list draws of its pending skills: its skills with a row for each still on its way, and those the list carries now, to let go of. */
export interface SkillsWithPending {
  readonly skills: readonly InstalledSkillSummary[];
  readonly carried: readonly PendingSkill[];
}

/** Whether `skills` carry the skill `pending` became: by its id, or by its scope and name, which no two skills share. */
function carries(skills: readonly InstalledSkillSummary[], pending: PendingSkill): boolean {
  return skills.some((skill) =>
    pending.skillId === undefined
      ? skill.scope === pending.scope && skill.name === pending.name
      : skill.id === pending.skillId,
  );
}

/** Whose list a pending skill is drawn in: the account reading, in one of its workspaces. */
export interface PendingSkillsReader {
  readonly accountId: string;
  readonly workspaceId: string;
}

/** `skills` of the reader's workspace with a row for each of the reader's own pending skills, a personal one's in every workspace's, they do not carry yet. */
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
