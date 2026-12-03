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

/**
 * workspace-environment-live.ts -- one workspace's environment variables as the host follows them over the service's held poll: the read declared, and the variables as Settings draws them.
 *
 * The service answers one statement while the reader is a member of the
 * workspace: each variable's name, whether it is a secret, and when and by
 * whom it was added and last changed. A value is sealed at rest, which no
 * statement can open, so a config's value rides beside the rows, opened by
 * the service as the list answers it, and a secret's never does, as it is
 * never answered to anyone (`workspace-environment-wire.ts`). The rows come
 * in no order, so the reader orders them by name, as the list answers them.
 */

/**
 * One workspace's environment variables as the host follows them: one row
 * each, by its name, which no two of a workspace share, and each config's
 * value beside them by its name. The service answers `not-found` for a
 * workspace the account is no member of.
 */
export const WORKSPACE_ENVIRONMENT_READ = liveRead({
  name: LIVE_READ.WORKSPACE_ENVIRONMENT,
  path: HOSTED_SERVICE_PATH.LIVE_WORKSPACE_ENVIRONMENT,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER, workspaceId: LIVE_PARAM.TEXT },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    /** One variable: its name, whether its value is never answered, when it was added and last changed, and who did each, null where their account is gone or it was never kept. */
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
  // Note that each config is a pair rather than a key of a record, so no name a variable may take, `__proto__` among them, ever stands as an object's key.
  beside: { configs: Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String })) },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type WorkspaceEnvironmentLiveAnswer = LiveReadAnswer<typeof WORKSPACE_ENVIRONMENT_READ>;

export type WorkspaceVariableLiveRow = LiveRowOf<typeof WORKSPACE_ENVIRONMENT_READ.parts.variables>;

/** A config's value as it rides beside the rows, by its name. */
export type WorkspaceConfigValue = (typeof WORKSPACE_ENVIRONMENT_READ.beside.configs.Type)[number];

/** A member a row names, by their id and name, where both stand. */
function memberOf(userId: string | null, name: string | null) {
  return userId === null || name === null ? undefined : { userId, name };
}

/**
 * The variables in name order as the list answers them, each config's
 * value from `configs` by its name. Note that a secret takes no value
 * whatever `configs` holds, so a value is drawn only for a row the service
 * answered as a config.
 */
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
