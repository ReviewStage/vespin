import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "../acts.js";
import { liveReadQuery } from "./live-read-query.js";

export function installedSkillsQuery(workspaceId: string | undefined) {
  return liveReadQuery(
    LIVE_READ.INSTALLED_SKILLS,
    workspaceId === undefined
      ? undefined
      : {
          ids: [workspaceId],
          follow: {
            kind: ACT_KIND.INSTALLED_SKILLS_FOLLOW,
            retry: ACT_KIND.INSTALLED_SKILLS_RETRY,
            key: { workspaceId },
          },
        },
  );
}

export function installedSkillContentQuery(
  workspaceId: string | undefined,
  skillId: string | undefined,
) {
  return liveReadQuery(
    LIVE_READ.INSTALLED_SKILL_CONTENT,
    workspaceId === undefined || skillId === undefined
      ? undefined
      : {
          ids: [workspaceId, skillId],
          follow: {
            kind: ACT_KIND.INSTALLED_SKILL_CONTENT_FOLLOW,
            retry: ACT_KIND.INSTALLED_SKILL_CONTENT_RETRY,
            key: { workspaceId, skillId },
          },
        },
  );
}
