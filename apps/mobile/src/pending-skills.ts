/**
 * pending-skills.ts -- a new skill still on its way behind Instant surfaces, on the phone: the sheet closes on Create, and the skill stands in Settings' Skills as Saving… until the list carries the skill the service made, which takes its slot (`@repo/features/pending-skills-model`); one refused keeps its fields for the next Create skill in its workspace.
 *
 * Note that both are held in memory alone, never written to disk, and gone
 * with the app, and each is the account's that asked: another signed in
 * here never sees them.
 */

import type { InstalledSkillSummary } from "@repo/features/installed-skill-route-wire";
import type { InstalledSkillScope } from "@repo/features/installed-skill-wire";
import {
  type PendingSkill,
  pendingSkillAsked,
  pendingSkillLetGo,
  pendingSkillMade,
  skillsWithPending,
} from "@repo/features/pending-skills-model";
import type { SkillForm } from "@repo/features/skill-form";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { useEffect, useMemo } from "react";

/** A refused create's fields, as its form was left, and who asked it where. */
export interface SkillLeft {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly scope: InstalledSkillScope;
  readonly form: SkillForm;
}

const pending = heldValue<readonly PendingSkill[]>([]);

/** The latest refused create's fields of each account's workspace. */
const left = heldValue<readonly SkillLeft[]>([]);

/** Whether `one` was left by the same account in the same workspace as `other`. */
function sameDoor(one: Pick<SkillLeft, "accountId" | "workspaceId">, other: SkillLeft): boolean {
  return one.accountId === other.accountId && one.workspaceId === other.workspaceId;
}

const NONE_CARRIED: readonly PendingSkill[] = [];

/** Stands a skill asked for under its key, until it is answered and carried, or refused. */
export function skillAsked(skill: PendingSkill): void {
  pending.set(pendingSkillAsked(pending.read(), skill));
}

/** The skill the service made for `key`, whose row stands until the list carries it. */
export function skillMade(key: string, skillId: string): void {
  pending.set(pendingSkillMade(pending.read(), key, skillId));
}

/** Lets go of the skill asked for under `key`, carried, or refused with its fields kept for the next Create skill. */
export function skillLetGo(key: string, refused?: SkillLeft): void {
  pending.set(pendingSkillLetGo(pending.read(), key));

  if (refused !== undefined) {
    left.set([...left.read().filter((each) => !sameDoor(refused, each)), refused]);
  }
}

/** The fields a refused create of `accountId`'s in `workspaceId` left, which the next Create skill there opens on. */
export function skillLeftIn(accountId: string, workspaceId: string): SkillLeft | undefined {
  return left.read().find((each) => sameDoor({ accountId, workspaceId }, each));
}

/** Lets go of a refused create's fields, once a Create skill opened on them. */
export function skillLeftTaken(taken: SkillLeft): void {
  left.set(left.read().filter((each) => each !== taken));
}

/** `skills` of `workspaceId` read by `accountId` with a row for each skill still on its way that they do not carry yet; one they carry is let go of after the render that drew it in its row's place. */
export function useWithPendingSkills(
  accountId: string | undefined,
  workspaceId: string,
  skills: readonly InstalledSkillSummary[] | undefined,
): readonly InstalledSkillSummary[] | undefined {
  const all = useHeldValue(pending);

  const drawn = useMemo(
    () =>
      skills === undefined || accountId === undefined
        ? undefined
        : skillsWithPending(skills, all, { accountId, workspaceId }),
    [skills, all, accountId, workspaceId],
  );

  const carried = drawn?.carried ?? NONE_CARRIED;

  useEffect(() => {
    for (const each of carried) skillLetGo(each.key);
  }, [carried]);

  return drawn?.skills ?? skills;
}
