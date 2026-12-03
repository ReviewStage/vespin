/**
 * pending-skills.ts -- a new skill still on its way behind Instant surfaces, in the panel: the form closes on Create, and the skill stands in Settings › Skills as Saving… until the list carries the skill the service made, which takes its slot (`@repo/features/pending-skills-model`).
 *
 * Note that what stands is held in this window's memory alone, its name and
 * description, and never written to disk, and is drawn for the account that
 * asked alone.
 */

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

/** Stands a skill asked for under its key, until it is answered and carried, or refused. */
export function skillAsked(skill: PendingSkill): void {
  pending.setState((was) => pendingSkillAsked(was, skill));
}

/** The skill the service made for `key`, whose row stands until the list carries it. */
export function skillMade(key: string, skillId: string): void {
  pending.setState((was) => pendingSkillMade(was, key, skillId));
}

/** Lets go of the skill asked for under `key`, refused or carried. */
export function skillLetGo(key: string): void {
  pending.setState((was) => pendingSkillLetGo(was, key));
}

/** `skills` of `workspaceId` read by `accountId` with a row for each skill still on its way that they do not carry yet; one they carry is let go of after the render that drew it in its row's place. */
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
