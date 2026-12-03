import type { InstalledSkillSummary } from "@repo/features/installed-skill-route-wire";
import {
  type PendingSkill,
  pendingSkillAsked,
  pendingSkillLetGo,
  pendingSkillMade,
  skillsWithPending,
} from "@repo/features/pending-skills-model";
import { Store, useSelector } from "@tanstack/react-store";
import { useEffect, useMemo } from "react";

const pending = new Store<readonly PendingSkill[]>([]);

const NONE_CARRIED: readonly PendingSkill[] = [];

export function skillAsked(skill: PendingSkill): void {
  pending.setState((was) => pendingSkillAsked(was, skill));
}

export function skillMade(key: string, skillId: string): void {
  pending.setState((was) => pendingSkillMade(was, key, skillId));
}

export function skillLetGo(key: string): void {
  pending.setState((was) => pendingSkillLetGo(was, key));
}

export function useWithPendingSkills(
  accountId: string | undefined,
  workspaceId: string,
  skills: readonly InstalledSkillSummary[] | undefined,
): readonly InstalledSkillSummary[] | undefined {
  const all = useSelector(pending, (state) => state);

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
