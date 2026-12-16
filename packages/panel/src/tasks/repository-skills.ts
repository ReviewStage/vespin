import { SKILLS_UNANSWERED, type SkillsRead, skillsReadOf } from "@repo/features/skill-mention";
import type { TasksSkillsAnswer, TasksSkillsParams } from "@repo/features/tasks-view";
import { keepIdentity } from "@repo/wire";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { repositorySkillsQueryOptions } from "./agent-reads.js";
import type { SkillSource } from "./skill-picker.js";

export function keptSkills(read: () => Promise<TasksSkillsAnswer>): SkillSource {
  let last: SkillsRead | undefined;

  const settle = (next: SkillsRead): SkillsRead => {
    if ("unread" in next && last !== undefined && "skills" in last) return last;
    last = last === undefined ? next : keepIdentity(last, next);

    return last;
  };

  return () =>
    read().then(
      (answer) => settle(skillsReadOf(answer)),
      () => settle({ unread: SKILLS_UNANSWERED }),
    );
}

function skillsParamsOf(
  workspaceId: string | undefined,
  repository: string | null | undefined,
): TasksSkillsParams | undefined {
  if (workspaceId === undefined) return undefined;

  return repository === null || repository === undefined
    ? { workspaceId }
    : { workspaceId, repository };
}

export function usePlaceSkills(
  workspaceId: string | undefined,
  repository: string | null | undefined,
): SkillSource | undefined {
  const queryClient = useQueryClient();

  return useMemo(() => {
    const params = skillsParamsOf(workspaceId, repository);

    return params === undefined
      ? undefined
      : keptSkills(() => queryClient.fetchQuery(repositorySkillsQueryOptions(params)));
  }, [queryClient, workspaceId, repository]);
}
