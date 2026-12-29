import { Schema } from "effect";
import { refuses } from "./contract/base.js";
import {
  type InstalledSkillSummary,
  installedSkillScopeReadSchema,
  installedSkillSourceReadSchema,
} from "./installed-skill-route-wire.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR, wireUuidSchema } from "./service-wire.js";

export const INSTALLED_SKILLS_READ = liveRead({
  name: LIVE_READ.INSTALLED_SKILLS,
  path: HOSTED_SERVICE_PATH.LIVE_INSTALLED_SKILLS,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER, workspaceId: LIVE_PARAM.TEXT },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    skills: liveRows({
      row: Schema.Struct({
        id: wireUuidSchema,
        scope: installedSkillScopeReadSchema,
        name: Schema.String,
        description: Schema.String,
        userInvocable: Schema.Boolean,
        source: installedSkillSourceReadSchema,
        enabled: Schema.Literal(true),
        workspaceId: Schema.NullOr(Schema.String),
        installedBy: Schema.NullOr(Schema.String),
        manageable: Schema.Boolean,
        createdAt: countedNumber,
        updatedAt: countedNumber,
      }),
      key: "id",
      order: [
        ["scope", ORDER.DESC],
        ["name", ORDER.ASC],
        ["id", ORDER.ASC],
      ],
    }),
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type InstalledSkillsLiveAnswer = LiveReadAnswer<typeof INSTALLED_SKILLS_READ>;

export type InstalledSkillLiveRow = LiveRowOf<typeof INSTALLED_SKILLS_READ.parts.skills> & {
  readonly pending?: true;
};

export function installedSkillSummaryOf({
  workspaceId,
  installedBy,
  manageable,
  createdAt,
  updatedAt,
  ...row
}: InstalledSkillLiveRow): InstalledSkillSummary {
  return {
    ...row,
    ...(workspaceId === null ? undefined : { workspaceId }),
    installedBy,
    manageable,
    createdAt,
    updatedAt,
  };
}
