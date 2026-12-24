import { manageableBy, offeredIn } from "@repo/database/models/installed-skill-store";
import { installedSkill } from "@repo/database/schemas/installed-skill";
import { TOPIC } from "@repo/database/sync/notification";
import { installedSkillSync } from "@repo/database/sync/tables";
import {
  INSTALLED_SKILLS_READ,
  installedSkillSummaryOf,
} from "@repo/features/installed-skill-live";
import { sql } from "drizzle-orm";
import { liveRowsStatement } from "../live-read-binding.js";
import { LIVE_SCOPE } from "../live-scope.js";
import { type ServeArgs, serveRows } from "../serve.js";

export const installedSkillsServed = serveRows(
  INSTALLED_SKILLS_READ,
  (db, { userId, input: { workspaceId } }: ServeArgs<{ readonly workspaceId: string }>) =>
    (ordered) => ({
      skills: liveRowsStatement(
        INSTALLED_SKILLS_READ.parts.skills,
        {
          ordered,
          columns: {
            id: installedSkill.id,
            scope: installedSkill.scope,
            name: installedSkill.name,
            description: installedSkill.description,
            userInvocable: installedSkill.userInvocable,
            source: installedSkill.source,
            enabled: sql<true>`true`,
            workspaceId: installedSkill.organizationId,
            installedBy: installedSkill.installedByUserId,
            manageable: manageableBy(userId),
          },
          instants: { createdAt: installedSkill.createdAt, updatedAt: installedSkill.updatedAt },
        },
        (selection) => db.selectInstalledSkills(selection, offeredIn(userId, workspaceId)),
      ),
    }),
  {
    scope: { of: LIVE_SCOPE.WORKSPACE, id: "workspaceId" },
    reads: [installedSkillSync],
    topics: ({ userId, workspaceId }) => [
      [TOPIC.WORKSPACE_SKILLS, workspaceId],
      [TOPIC.ACCOUNT_SKILLS, userId],
      [TOPIC.ACCOUNT, userId],
    ],
    input: ({ workspaceId }) => ({ workspaceId }),
    answer: ({ skills }) => skills.map(installedSkillSummaryOf),
  },
);

export const installedSkillsRead = installedSkillsServed.live;
