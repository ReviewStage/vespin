import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { refuses } from "./contract/base.js";
import {
  LIVE_MODE,
  LIVE_PARAM,
  type LiveRowOf,
  liveRead,
  liveRows,
  ORDER,
  orderedLiveRows,
} from "./live-read.js";
import { LIVE_USER_QUERY } from "./live-wire.js";
import { HOSTED_SERVICE_PATH } from "./service-paths.js";
import { countedNumber, HOSTED_API_ERROR } from "./service-wire.js";
import {
  DESCRIPTION_ACTOR,
  DESCRIPTION_HISTORY_BOUNDS,
  type DescriptionRevisionLine,
  type DescriptionRevisionsAnswer,
  descriptionRevisionSeqSchema,
  UNKNOWN_AGENT_LABEL,
} from "./task-wire.js";
import { withVia, writeViaRowFields } from "./write-via.js";

export const TASK_HISTORY_READ = liveRead({
  name: "taskHistory",
  path: HOSTED_SERVICE_PATH.LIVE_TASK_HISTORY,
  params: { id: LIVE_PARAM.ID, [LIVE_USER_QUERY]: LIVE_PARAM.USER },
  mode: LIVE_MODE.DELTA,
  parts: {
    revisions: liveRows({
      row: EffectSchema.Struct({
        seq: descriptionRevisionSeqSchema,
        actor: literalsReadingUnknown(Object.values(DESCRIPTION_ACTOR), DESCRIPTION_ACTOR.EARLIER),
        editorId: EffectSchema.NullOr(EffectSchema.String),
        editorName: EffectSchema.NullOr(EffectSchema.String),
        liveSessionId: EffectSchema.NullOr(EffectSchema.String),
        agentId: EffectSchema.NullOr(EffectSchema.String),
        agentModel: EffectSchema.NullOr(EffectSchema.String),
        agentTitle: EffectSchema.NullOr(EffectSchema.String),
        callId: EffectSchema.NullOr(EffectSchema.String),
        changes: countedNumber,
        restoredFrom: EffectSchema.NullOr(descriptionRevisionSeqSchema),
        at: countedNumber,
        startedAt: countedNumber,
        restoredAt: EffectSchema.NullOr(countedNumber),
        ...writeViaRowFields,
      }),
      key: "seq",
      order: [["seq", ORDER.DESC]],
    }),
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

type TaskHistoryLiveRow = LiveRowOf<typeof TASK_HISTORY_READ.parts.revisions>;

function revisionLineOf(row: TaskHistoryLiveRow): DescriptionRevisionLine {
  return {
    seq: row.seq,
    lastEdit: {
      actor: row.actor,
      ...(row.editorId === null || row.editorName === null
        ? undefined
        : withVia({ by: { userId: row.editorId, name: row.editorName } }, row)),
      ...(row.actor === DESCRIPTION_ACTOR.AGENT
        ? { label: row.agentTitle ?? row.agentModel ?? UNKNOWN_AGENT_LABEL }
        : undefined),
      ...(row.agentId === null ? undefined : { agentId: row.agentId }),
      at: row.at,
      duringCall: false,
    },
    ...(row.agentId === null ? undefined : { agentId: row.agentId }),
    startedAt: row.startedAt,
    changes: row.changes,
    ...(row.restoredFrom === null || row.restoredAt === null
      ? undefined
      : { restoredFrom: { seq: row.restoredFrom, at: row.restoredAt } }),
  };
}

export function revisionsOfLiveRows(
  rows: typeof TASK_HISTORY_READ.rows.Type,
): DescriptionRevisionsAnswer {
  const newest = orderedLiveRows(TASK_HISTORY_READ.parts.revisions, rows.revisions);
  const page = newest.slice(0, DESCRIPTION_HISTORY_BOUNDS.PAGE);
  const revisions = page.map(revisionLineOf);
  const oldest = page.at(-1);

  return newest.length > page.length && oldest !== undefined
    ? { revisions, earlier: oldest.seq }
    : { revisions };
}
