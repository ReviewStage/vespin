import { Schema, type Types } from "effect";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveReadAnswer,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_READ, LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";
import type { WorkspaceVariable } from "./workspace-environment-wire.js";

export const WORKSPACE_ENVIRONMENT_READ = liveRead({
  name: LIVE_READ.WORKSPACE_ENVIRONMENT,
  path: HOSTED_SERVICE_PATH.LIVE_WORKSPACE_ENVIRONMENT,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER, workspaceId: LIVE_PARAM.TEXT },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    variables: liveRows({
      row: Schema.Struct({
        name: Schema.String,
        secret: Schema.Boolean,
        createdAt: countedNumber,
        updatedAt: countedNumber,
        createdById: Schema.NullOr(Schema.String),
        createdByName: Schema.NullOr(Schema.String),
        updatedById: Schema.NullOr(Schema.String),
        updatedByName: Schema.NullOr(Schema.String),
      }),
      key: "name",
      order: [["name", ORDER.ASC]],
    }),
  },
  beside: { configs: Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String })) },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type WorkspaceEnvironmentLiveAnswer = LiveReadAnswer<typeof WORKSPACE_ENVIRONMENT_READ>;

export type WorkspaceVariableLiveRow = LiveRowOf<typeof WORKSPACE_ENVIRONMENT_READ.parts.variables>;

export type WorkspaceConfigValue = (typeof WORKSPACE_ENVIRONMENT_READ.beside.configs.Type)[number];

function memberOf(userId: string | null, name: string | null) {
  return userId === null || name === null ? undefined : { userId, name };
}

export function workspaceVariablesOfLive(
  rows: readonly WorkspaceVariableLiveRow[],
  configs: readonly WorkspaceConfigValue[],
): readonly WorkspaceVariable[] {
  const values = new Map(configs.map(({ name, value }) => [name, value]));

  return orderedLiveRows(WORKSPACE_ENVIRONMENT_READ.parts.variables, rows).map((row) => {
    const variable: Types.Mutable<WorkspaceVariable> = {
      name: row.name,
      secret: row.secret,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };

    const value = row.secret ? undefined : values.get(row.name);
    const createdBy = memberOf(row.createdById, row.createdByName);
    const updatedBy = memberOf(row.updatedById, row.updatedByName);

    if (value !== undefined) variable.value = value;

    if (createdBy !== undefined) variable.createdBy = createdBy;

    if (updatedBy !== undefined) variable.updatedBy = updatedBy;

    return variable;
  });
}
