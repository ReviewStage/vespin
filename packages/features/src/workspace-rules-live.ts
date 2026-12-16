import { literalsReadingUnknown } from "@repo/wire";
import { Schema } from "effect";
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
import {
  WORKSPACE_RULE_STATE,
  type WorkspaceRule,
  type WorkspaceRulesAnswer,
} from "./workspace-rule-wire.js";

export const WORKSPACE_RULES_READ = liveRead({
  name: LIVE_READ.WORKSPACE_RULES,
  path: HOSTED_SERVICE_PATH.LIVE_WORKSPACE_RULES,
  params: { [LIVE_USER_QUERY]: LIVE_PARAM.USER, workspaceId: LIVE_PARAM.TEXT },
  mode: LIVE_MODE.SNAPSHOT,
  parts: {
    rules: liveRows({
      row: Schema.Struct({
        id: Schema.String,
        text: Schema.String,
        state: literalsReadingUnknown(
          Object.values(WORKSPACE_RULE_STATE),
          WORKSPACE_RULE_STATE.PROPOSED,
        ),
        addedById: Schema.NullOr(Schema.String),
        addedByName: Schema.NullOr(Schema.String),
        pinnedAt: Schema.NullOr(countedNumber),
        editedById: Schema.NullOr(Schema.String),
        editedByName: Schema.NullOr(Schema.String),
        editedAt: Schema.NullOr(countedNumber),
        sourceAgentId: Schema.NullOr(Schema.String),
        sourceAgentName: Schema.NullOr(Schema.String),
        sourceTaskId: Schema.NullOr(Schema.String),
        sourceTaskName: Schema.NullOr(Schema.String),
        createdAt: countedNumber,
        updatedAt: countedNumber,
      }),
      key: "id",
      order: [
        ["createdAt", ORDER.ASC],
        ["id", ORDER.ASC],
      ],
    }),
  },
  refuses: refuses(HOSTED_API_ERROR.NOT_FOUND),
});

export type WorkspaceRulesLiveAnswer = LiveReadAnswer<typeof WORKSPACE_RULES_READ>;

export type WorkspaceRuleLiveRow = LiveRowOf<typeof WORKSPACE_RULES_READ.parts.rules>;

function personOf(userId: string | null, name: string | null): WorkspaceRule["addedBy"] {
  return userId === null || name === null ? null : { userId, name };
}

function sourceOf(row: WorkspaceRuleLiveRow): WorkspaceRule["source"] {
  return row.sourceAgentId === null || row.sourceAgentName === null
    ? null
    : {
        agentId: row.sourceAgentId,
        agentName: row.sourceAgentName,
        taskId: row.sourceTaskId,
        taskName: row.sourceTaskName,
      };
}

function workspaceRuleOfLiveRow(row: WorkspaceRuleLiveRow): WorkspaceRule {
  return {
    id: row.id,
    text: row.text,
    state: row.state,
    addedBy: personOf(row.addedById, row.addedByName),
    pinnedAt: row.pinnedAt,
    editedBy: personOf(row.editedById, row.editedByName),
    editedAt: row.editedAt,
    source: sourceOf(row),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function workspaceRuleLiveRowOf(rule: WorkspaceRule): WorkspaceRuleLiveRow {
  return {
    id: rule.id,
    text: rule.text,
    state: rule.state,
    addedById: rule.addedBy?.userId ?? null,
    addedByName: rule.addedBy?.name ?? null,
    pinnedAt: rule.pinnedAt,
    editedById: rule.editedBy?.userId ?? null,
    editedByName: rule.editedBy?.name ?? null,
    editedAt: rule.editedAt,
    sourceAgentId: rule.source?.agentId ?? null,
    sourceAgentName: rule.source?.agentName ?? null,
    sourceTaskId: rule.source?.taskId ?? null,
    sourceTaskName: rule.source?.taskName ?? null,
    createdAt: rule.createdAt,
    updatedAt: rule.updatedAt,
  };
}

function byPinning(a: WorkspaceRule, b: WorkspaceRule): number {
  return (a.pinnedAt ?? a.createdAt) - (b.pinnedAt ?? b.createdAt);
}

export function workspaceRulesOfLiveRows(
  rows: readonly WorkspaceRuleLiveRow[],
): WorkspaceRulesAnswer {
  const rules = orderedLiveRows(WORKSPACE_RULES_READ.parts.rules, rows).map(workspaceRuleOfLiveRow);

  return {
    pinned: rules.filter((rule) => rule.state === WORKSPACE_RULE_STATE.PINNED).toSorted(byPinning),
    proposed: rules.filter((rule) => rule.state === WORKSPACE_RULE_STATE.PROPOSED),
  };
}
