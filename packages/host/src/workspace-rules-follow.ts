import { WORKSPACE_CALL_FAILURE } from "@repo/features";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  WORKSPACE_RULE_STATE,
  type WorkspaceRulesAnswer,
  type WorkspaceRuleWriteAnswer,
} from "@repo/features/workspace-rule-wire";
import {
  WORKSPACE_RULES_READ,
  type WorkspaceRuleLiveRow,
  type WorkspaceRulesLiveAnswer,
  workspaceRuleLiveRowOf,
  workspaceRulesOfLiveRows,
} from "@repo/features/workspace-rules-live";
import {
  type EntityPool,
  type FieldChange,
  fieldKind,
  type Refused,
  ROW_GONE,
  type WriteDeclaration,
  type Written,
} from "@repo/sync";
import { Effect, Schema, type Scope } from "effect";
import { type AppWorkspaceRules, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, keptWhile, NOT_STORED } from "./held-kept.js";
import { type HeldSlice, heldSlice } from "./live-collection.js";
import { followLiveRead, type LiveReadUnanswered } from "./live-read-follow.js";

const WORKSPACE_RULE = fieldKind((row: WorkspaceRuleLiveRow) => row.id);

const KEPT_WORKSPACES = 16;

export interface WorkspaceRulesDependencies {
  readonly seal: (
    workspaceId: string,
  ) => (
    poll: boolean,
    after?: string,
  ) => Effect.Effect<WorkspaceRulesLiveAnswer | LiveReadUnanswered>;
  readonly gate: () => boolean;
  readonly pool: EntityPool;
  readonly tell: (held: AppWorkspaceRules) => void;
  readonly held?: HeldKeptStore | undefined;
  readonly reachesWorkspace: (workspaceId: string) => boolean;
}

function keptRules(store: HeldKeptStore): HeldKept<string, WorkspaceRulesAnswer> {
  return keptHeld(store, {
    read: "workspace-rules",
    version: 1,
    entries: KEPT_WORKSPACES,
    keyOf: (workspaceId: string) => workspaceId,
    schema: Schema.Array(WORKSPACE_RULES_READ.parts.rules.row),
    keptOf: ({ pinned, proposed }: WorkspaceRulesAnswer) =>
      [...pinned, ...proposed].map(workspaceRuleLiveRowOf),
    rowsOf: (rows): WorkspaceRulesAnswer => workspaceRulesOfLiveRows(rows),
  });
}

export function heldWorkspaceRules(
  dependencies: WorkspaceRulesDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.WORKSPACE_RULES, string>({
    empty: NO_KEYS_HELD,
    path: (workspaceId) => [workspaceId],
    gate: dependencies.gate,
    follow: (workspaceId, answers) =>
      followLiveRead(
        {
          seal: dependencies.seal(workspaceId),
          rows: WORKSPACE_RULES_READ.rows,
          part: "rules",
          pool: dependencies.pool,
          kind: WORKSPACE_RULE,
          endsFollow: (failure) =>
            failure === LIVE_SIGNED_OUT.failure ||
            failure === WORKSPACE_CALL_FAILURE.NOT_FOUND ||
            failure === WORKSPACE_CALL_FAILURE.NOT_PERMITTED,
          beside: () => undefined,
          draw: (rows) => workspaceRulesOfLiveRows(rows),
        },
        answers,
      ),
    tell: dependencies.tell,
    kept:
      dependencies.held === undefined
        ? NOT_STORED
        : keptWhile(keptRules(dependencies.held), dependencies.reachesWorkspace),
  });
}

export type RuleWritten<Answer> =
  | { readonly answer: Answer; readonly written: WorkspaceRuleWriteAnswer }
  | { readonly refused: Answer };

export interface RuleAsked {
  readonly workspaceId: string;
  readonly id: string;
}

export interface RuleTextAsked extends RuleAsked {
  readonly text: string;
}

export interface RuleApproveAsked extends RuleAsked {
  readonly text?: string;
}

export interface RuleAddAsked {
  readonly workspaceId: string;
  readonly text: string;
}

export interface RuleWriter {
  readonly by: { readonly userId: string; readonly name: string } | undefined;
  readonly at: number;
}

type RuleDeclaration<Input, Answer> = WriteDeclaration<
  WorkspaceRuleLiveRow,
  FieldChange<WorkspaceRuleLiveRow>,
  Input,
  Answer
>;

function confirmed<Answer>(
  sent: RuleWritten<Answer>,
): Written<FieldChange<WorkspaceRuleLiveRow>, Answer> | Refused<Answer> {
  if ("refused" in sent) return sent;
  const { txid } = sent.written;

  return txid === undefined
    ? { answer: sent.answer, txid, taken: () => ({}) }
    : { answer: sent.answer, txid };
}

export function ruleAdded<Answer>(
  send: (asked: RuleAddAsked) => Effect.Effect<RuleWritten<Answer>>,
): RuleDeclaration<RuleAddAsked, Answer> {
  return {
    kind: WORKSPACE_RULE,
    keys: () => [],
    change: () => () => ({}),
    send: (asked) => Effect.map(send(asked), confirmed),
  };
}

export function ruleEdited<Answer>(
  send: (asked: RuleTextAsked) => Effect.Effect<RuleWritten<Answer>>,
): RuleDeclaration<RuleTextAsked & RuleWriter, Answer> {
  return {
    kind: WORKSPACE_RULE,
    keys: ({ id }) => [id],
    change:
      ({ text, by, at }) =>
      (row) =>
        row.text === text
          ? {}
          : {
              text,
              editedAt: at,
              updatedAt: at,
              ...(by === undefined ? undefined : { editedById: by.userId, editedByName: by.name }),
            },
    send: ({ by: _by, at: _at, ...asked }) => Effect.map(send(asked), confirmed),
  };
}

export function rulePinned<Answer>(
  send: (asked: RuleApproveAsked) => Effect.Effect<RuleWritten<Answer>>,
): RuleDeclaration<RuleApproveAsked & RuleWriter, Answer> {
  return {
    kind: WORKSPACE_RULE,
    keys: ({ id }) => [id],
    change:
      ({ text, by, at }) =>
      () => ({
        state: WORKSPACE_RULE_STATE.PINNED,
        pinnedAt: at,
        updatedAt: at,
        ...(text === undefined ? undefined : { text }),
        ...(by === undefined ? undefined : { addedById: by.userId, addedByName: by.name }),
      }),
    send: ({ by: _by, at: _at, ...asked }) => Effect.map(send(asked), confirmed),
  };
}

export function ruleRemoved<Answer>(
  send: (asked: RuleAsked) => Effect.Effect<RuleWritten<Answer>>,
): RuleDeclaration<RuleAsked, Answer> {
  return {
    kind: WORKSPACE_RULE,
    keys: ({ id }) => [id],
    change: () => () => ROW_GONE,
    send: (asked) => Effect.map(send(asked), confirmed),
  };
}
