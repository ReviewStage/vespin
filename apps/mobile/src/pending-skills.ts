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

export interface SkillLeft {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly scope: InstalledSkillScope;
  readonly form: SkillForm;
}

const pending = heldValue<readonly PendingSkill[]>([]);

const left = heldValue<readonly SkillLeft[]>([]);

function sameDoor(one: Pick<SkillLeft, "accountId" | "workspaceId">, other: SkillLeft): boolean {
  return one.accountId === other.accountId && one.workspaceId === other.workspaceId;
}

const NONE_CARRIED: readonly PendingSkill[] = [];

export function skillAsked(skill: PendingSkill): void {
  pending.set(pendingSkillAsked(pending.read(), skill));
}

export function skillMade(key: string, skillId: string): void {
  pending.set(pendingSkillMade(pending.read(), key, skillId));
}

export function skillLetGo(key: string, refused?: SkillLeft): void {
  pending.set(pendingSkillLetGo(pending.read(), key));

  if (refused !== undefined) {
    left.set([...left.read().filter((each) => !sameDoor(refused, each)), refused]);
  }
}

export function skillLeftIn(accountId: string, workspaceId: string): SkillLeft | undefined {
  return left.read().find((each) => sameDoor({ accountId, workspaceId }, each));
}

export function skillLeftTaken(taken: SkillLeft): void {
  left.set(left.read().filter((each) => each !== taken));
}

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
