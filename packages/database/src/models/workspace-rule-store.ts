import { isWireUuid } from "@repo/features";
import {
  WORKSPACE_RULE_BOUNDS,
  WORKSPACE_RULE_STATE,
  type WorkspaceRuleState,
} from "@repo/features/workspace-rule-wire";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { TXID_RETURNING } from "../core/txid.js";
import { agentTable } from "../schemas/agent.js";
import { task } from "../schemas/task.js";
import { workspaceRule } from "../schemas/workspace-rule.js";
import { InstantColumnSchema } from "./columns.js";
import { lockOrganizationRow } from "./organization-store.js";
import { agentVisibleTo } from "./workspace-store.js";

export type WorkspaceRuleStoreEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const WORKSPACE_RULE_OUTCOME = {
  PINNED: "pinned",
  PROPOSED: "proposed",
  EDITED: "edited",
  REMOVED: "removed",
  ALREADY_PINNED: "already_pinned",
  ALREADY_PROPOSED: "already_proposed",
  FULL: "full",
  TEXT_OUT_OF_BOUNDS: "text_out_of_bounds",
  NOT_FOUND: "not_found",
} as const;

export interface WorkspaceRuleSource {
  readonly agentId: string;
}

export interface StoredWorkspaceRule {
  readonly id: string;
  readonly text: string;
  readonly state: WorkspaceRuleState;
  readonly addedByUserId: string | null;
  readonly pinnedAt: number | null;
  readonly editedByUserId: string | null;
  readonly editedAt: number | null;
  readonly agentId: string | null;
  readonly taskId: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface WorkspaceRuleSourceRead {
  readonly agentId: string;
  readonly agentName: string;
  readonly taskId: string | null;
  readonly taskName: string | null;
}

type RuleKept =
  | typeof WORKSPACE_RULE_OUTCOME.PINNED
  | typeof WORKSPACE_RULE_OUTCOME.PROPOSED
  | typeof WORKSPACE_RULE_OUTCOME.EDITED
  | typeof WORKSPACE_RULE_OUTCOME.REMOVED
  | typeof WORKSPACE_RULE_OUTCOME.ALREADY_PINNED
  | typeof WORKSPACE_RULE_OUTCOME.ALREADY_PROPOSED;

type RuleRefused =
  | typeof WORKSPACE_RULE_OUTCOME.FULL
  | typeof WORKSPACE_RULE_OUTCOME.TEXT_OUT_OF_BOUNDS
  | typeof WORKSPACE_RULE_OUTCOME.NOT_FOUND;

export type WorkspaceRuleOutcome<
  Kept extends RuleKept = RuleKept,
  Refused extends RuleRefused = RuleRefused,
> =
  | { readonly kind: Kept; readonly rule: StoredWorkspaceRule; readonly txid?: string }
  | { readonly kind: Refused };

const RuleRowSchema = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  state: Schema.Literals(Object.values(WORKSPACE_RULE_STATE)),
  addedByUserId: Schema.NullOr(Schema.String),
  pinnedAt: Schema.NullOr(InstantColumnSchema),
  editedByUserId: Schema.NullOr(Schema.String),
  editedAt: Schema.NullOr(InstantColumnSchema),
  agentId: Schema.NullOr(Schema.String),
  taskId: Schema.NullOr(Schema.String),
  createdAt: InstantColumnSchema,
  updatedAt: InstantColumnSchema,
});

const ROW_COLUMNS = {
  id: workspaceRule.id,
  text: workspaceRule.text,
  state: workspaceRule.state,
  addedByUserId: workspaceRule.addedByUserId,
  pinnedAt: workspaceRule.pinnedAt,
  editedByUserId: workspaceRule.editedByUserId,
  editedAt: workspaceRule.editedAt,
  agentId: workspaceRule.agentId,
  taskId: workspaceRule.taskId,
  createdAt: workspaceRule.createdAt,
  updatedAt: workspaceRule.updatedAt,
};

const WrittenRuleRowSchema = Schema.Struct({ ...RuleRowSchema.fields, txid: Schema.String });

type WrittenRuleRow = typeof WrittenRuleRowSchema.Type;

const WRITTEN_COLUMNS = { ...ROW_COLUMNS, ...TXID_RETURNING };

const RuleKeySchema = Schema.Struct({ organizationId: Schema.String, id: Schema.String });

const findRules = SqlSchema.findAll({
  Request: Schema.String,
  Result: RuleRowSchema,
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select(ROW_COLUMNS)
        .from(workspaceRule)
        .where(eq(workspaceRule.organizationId, organizationId))
        .orderBy(asc(workspaceRule.pinnedAt), asc(workspaceRule.createdAt), asc(workspaceRule.id)),
    ),
});

const findSourceAgent = SqlSchema.findOneOption({
  Request: Schema.Struct({ organizationId: Schema.String, agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String, taskId: Schema.NullOr(Schema.String) }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({ id: agentTable.id, taskId: agentTable.taskId })
        .from(agentTable)
        .where(
          and(eq(agentTable.id, key.agentId), eq(agentTable.organizationId, key.organizationId)),
        ),
    ),
});

const findRuleSources = SqlSchema.findAll({
  Request: Schema.Struct({
    readerId: Schema.String,
    organizationId: Schema.String,
    agentIds: Schema.Array(Schema.String),
  }),
  Result: Schema.Struct({
    agentId: Schema.String,
    agentName: Schema.String,
    taskId: Schema.NullOr(Schema.String),
    taskName: Schema.NullOr(Schema.String),
  }),
  execute: (key) =>
    Database.use((db) =>
      db
        .select({
          agentId: agentTable.id,
          agentName: sql<string>`coalesce(${agentTable.title}, ${agentTable.model})`,
          taskId: task.id,
          taskName: task.name,
        })
        .from(agentTable)
        .leftJoin(task, eq(task.id, agentTable.taskId))
        .where(
          and(
            eq(agentTable.organizationId, key.organizationId),
            inArray(agentTable.id, [...key.agentIds]),
            agentVisibleTo(key.readerId),
          ),
        ),
    ),
});

const insertRule = SqlSchema.findOneOption({
  Request: Schema.Struct({
    organizationId: Schema.String,
    text: Schema.String,
    state: Schema.Literals(Object.values(WORKSPACE_RULE_STATE)),
    addedByUserId: Schema.NullOr(Schema.String),
    agentId: Schema.NullOr(Schema.String),
    taskId: Schema.NullOr(Schema.String),
    pinnedAt: Schema.NullOr(Schema.Date),
    now: Schema.Date,
  }),
  Result: WrittenRuleRowSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .insert(workspaceRule)
        .values({
          organizationId: write.organizationId,
          text: write.text,
          state: write.state,
          addedByUserId: write.addedByUserId,
          pinnedAt: write.pinnedAt,
          agentId: write.agentId,
          taskId: write.taskId,
          createdAt: write.now,
          updatedAt: write.now,
        })
        .returning(WRITTEN_COLUMNS),
    ),
});

const updateRuleText = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...RuleKeySchema.fields,
    text: Schema.String,
    editedByUserId: Schema.String,
    now: Schema.Date,
  }),
  Result: WrittenRuleRowSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .update(workspaceRule)
        .set({
          text: write.text,
          editedByUserId: write.editedByUserId,
          editedAt: write.now,
          updatedAt: write.now,
        })
        .where(
          and(
            eq(workspaceRule.organizationId, write.organizationId),
            eq(workspaceRule.id, write.id),
          ),
        )
        .returning(WRITTEN_COLUMNS),
    ),
});

const pinProposedRule = SqlSchema.findOneOption({
  Request: Schema.Struct({
    ...RuleKeySchema.fields,
    text: Schema.String,
    addedByUserId: Schema.String,
    pinnedAt: Schema.Date,
    now: Schema.Date,
  }),
  Result: WrittenRuleRowSchema,
  execute: (write) =>
    Database.use((db) =>
      db
        .update(workspaceRule)
        .set({
          text: write.text,
          state: WORKSPACE_RULE_STATE.PINNED,
          addedByUserId: write.addedByUserId,
          pinnedAt: write.pinnedAt,
          updatedAt: write.now,
        })
        .where(
          and(
            eq(workspaceRule.organizationId, write.organizationId),
            eq(workspaceRule.id, write.id),
            eq(workspaceRule.state, WORKSPACE_RULE_STATE.PROPOSED),
          ),
        )
        .returning(WRITTEN_COLUMNS),
    ),
});

const deleteRule = SqlSchema.findOneOption({
  Request: RuleKeySchema,
  Result: WrittenRuleRowSchema,
  execute: (key) =>
    Database.use((db) =>
      db
        .delete(workspaceRule)
        .where(
          and(eq(workspaceRule.organizationId, key.organizationId), eq(workspaceRule.id, key.id)),
        )
        .returning(WRITTEN_COLUMNS),
    ),
});

function storedOf(row: typeof RuleRowSchema.Type): StoredWorkspaceRule {
  return {
    id: row.id,
    text: row.text,
    state: row.state,
    addedByUserId: row.addedByUserId,
    pinnedAt: row.pinnedAt === null ? null : row.pinnedAt.getTime(),
    editedByUserId: row.editedByUserId,
    editedAt: row.editedAt === null ? null : row.editedAt.getTime(),
    agentId: row.agentId,
    taskId: row.taskId,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

function keptAs<Kept extends RuleKept>(
  kind: Kept,
  row: Option.Option<WrittenRuleRow>,
): WorkspaceRuleOutcome<Kept, typeof WORKSPACE_RULE_OUTCOME.NOT_FOUND> {
  return Option.match(row, {
    onNone: () => ({ kind: WORKSPACE_RULE_OUTCOME.NOT_FOUND }),
    onSome: (kept) => ({ kind, rule: storedOf(kept), txid: kept.txid }),
  });
}

function sameWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[.!]+$/u, "");
}

function boundedText(text: string): Option.Option<string> {
  const trimmed = text.trim();

  return trimmed.length > 0 && trimmed.length <= WORKSPACE_RULE_BOUNDS.MAX_CHARS
    ? Option.some(trimmed)
    : Option.none();
}

const NOT_FOUND = { kind: WORKSPACE_RULE_OUTCOME.NOT_FOUND } as const;
const FULL = { kind: WORKSPACE_RULE_OUTCOME.FULL } as const;
const TEXT_OUT_OF_BOUNDS = { kind: WORKSPACE_RULE_OUTCOME.TEXT_OUT_OF_BOUNDS } as const;

function inLockedWorkspace<A>(
  organizationId: string,
  body: (rules: readonly StoredWorkspaceRule[]) => WorkspaceRuleStoreEffect<A>,
  missing: A,
): WorkspaceRuleStoreEffect<A> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        if (Option.isNone(yield* lockOrganizationRow(organizationId))) return missing;

        return yield* body((yield* findRules(organizationId)).map(storedOf));
      }),
    ),
  );
}

function sourceOf(
  organizationId: string,
  source: WorkspaceRuleSource | undefined,
): WorkspaceRuleStoreEffect<Option.Option<{ agentId: string | null; taskId: string | null }>> {
  if (source === undefined) return Effect.succeedSome({ agentId: null, taskId: null });

  if (!isWireUuid(source.agentId)) return Effect.succeedNone;

  return Effect.map(findSourceAgent({ organizationId, agentId: source.agentId }), (agent) =>
    Option.map(agent, (found) => ({ agentId: found.id, taskId: found.taskId })),
  );
}

function pinnedCount(rules: readonly StoredWorkspaceRule[]): number {
  return rules.filter((rule) => rule.state === WORKSPACE_RULE_STATE.PINNED).length;
}

function ruleWithWords(
  rules: readonly StoredWorkspaceRule[],
  text: string,
  except?: string,
): StoredWorkspaceRule | undefined {
  const words = sameWords(text);

  return rules.find((rule) => rule.id !== except && sameWords(rule.text) === words);
}

function nextPinAt(rules: readonly StoredWorkspaceRule[], now: Date): Date {
  const latest = Math.max(...rules.map((rule) => rule.pinnedAt ?? Number.NEGATIVE_INFINITY));

  return latest < now.getTime() ? now : new Date(latest + 1);
}

function answeredBy(rule: StoredWorkspaceRule) {
  return {
    kind:
      rule.state === WORKSPACE_RULE_STATE.PINNED
        ? WORKSPACE_RULE_OUTCOME.ALREADY_PINNED
        : WORKSPACE_RULE_OUTCOME.ALREADY_PROPOSED,
    rule,
  };
}

function stateOf(rules: readonly StoredWorkspaceRule[], state: WorkspaceRuleState) {
  return rules.filter((rule) => rule.state === state);
}

export function listPinnedWorkspaceRules(
  organizationId: string,
): WorkspaceRuleStoreEffect<readonly StoredWorkspaceRule[]> {
  return Effect.map(findRules(organizationId), (rows) =>
    stateOf(rows.map(storedOf), WORKSPACE_RULE_STATE.PINNED),
  );
}

export function listProposedWorkspaceRules(
  organizationId: string,
): WorkspaceRuleStoreEffect<readonly StoredWorkspaceRule[]> {
  return Effect.map(findRules(organizationId), (rows) =>
    stateOf(rows.map(storedOf), WORKSPACE_RULE_STATE.PROPOSED),
  );
}

export function listWorkspaceRules(
  organizationId: string,
): WorkspaceRuleStoreEffect<readonly StoredWorkspaceRule[]> {
  return Effect.map(findRules(organizationId), (rows) => rows.map(storedOf));
}

export function readWorkspaceRuleSources(
  readerId: string,
  organizationId: string,
  rules: readonly Pick<StoredWorkspaceRule, "agentId">[],
): WorkspaceRuleStoreEffect<ReadonlyMap<string, WorkspaceRuleSourceRead>> {
  const agentIds = [
    ...new Set(rules.flatMap((rule) => (rule.agentId === null ? [] : [rule.agentId]))),
  ];

  if (agentIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(
    findRuleSources({ readerId, organizationId, agentIds }),
    (rows) => new Map(rows.map((source) => [source.agentId, source])),
  );
}

export function addWorkspaceRule(
  organizationId: string,
  userId: string,
  text: string,
  source?: WorkspaceRuleSource,
): WorkspaceRuleStoreEffect<
  WorkspaceRuleOutcome<
    typeof WORKSPACE_RULE_OUTCOME.PINNED | typeof WORKSPACE_RULE_OUTCOME.ALREADY_PINNED
  >
> {
  const bounded = boundedText(text);

  if (Option.isNone(bounded)) return Effect.succeed(TEXT_OUT_OF_BOUNDS);
  const words = bounded.value;

  return inLockedWorkspace(
    organizationId,
    (rules) =>
      Effect.gen(function* () {
        const from = yield* sourceOf(organizationId, source);

        if (Option.isNone(from)) return NOT_FOUND;
        const same = ruleWithWords(rules, words);

        if (same?.state === WORKSPACE_RULE_STATE.PINNED) {
          return { kind: WORKSPACE_RULE_OUTCOME.ALREADY_PINNED, rule: same };
        }

        if (pinnedCount(rules) >= WORKSPACE_RULE_BOUNDS.MAX_PINNED) return FULL;
        const now = yield* DateTime.nowAsDate;

        if (same !== undefined) {
          return keptAs(
            WORKSPACE_RULE_OUTCOME.PINNED,
            yield* pinProposedRule({
              organizationId,
              id: same.id,
              text: words,
              addedByUserId: userId,
              pinnedAt: nextPinAt(rules, now),
              now,
            }),
          );
        }

        return keptAs(
          WORKSPACE_RULE_OUTCOME.PINNED,
          yield* insertRule({
            organizationId,
            text: words,
            state: WORKSPACE_RULE_STATE.PINNED,
            addedByUserId: userId,
            ...from.value,
            pinnedAt: nextPinAt(rules, now),
            now,
          }),
        );
      }),
    NOT_FOUND,
  );
}

export function proposeWorkspaceRule(
  organizationId: string,
  text: string,
  source: WorkspaceRuleSource,
): WorkspaceRuleStoreEffect<
  WorkspaceRuleOutcome<
    | typeof WORKSPACE_RULE_OUTCOME.PROPOSED
    | typeof WORKSPACE_RULE_OUTCOME.ALREADY_PINNED
    | typeof WORKSPACE_RULE_OUTCOME.ALREADY_PROPOSED,
    typeof WORKSPACE_RULE_OUTCOME.TEXT_OUT_OF_BOUNDS | typeof WORKSPACE_RULE_OUTCOME.NOT_FOUND
  >
> {
  const bounded = boundedText(text);

  if (Option.isNone(bounded)) return Effect.succeed(TEXT_OUT_OF_BOUNDS);
  const words = bounded.value;

  return inLockedWorkspace(
    organizationId,
    (rules) =>
      Effect.gen(function* () {
        const from = yield* sourceOf(organizationId, source);

        if (Option.isNone(from)) return NOT_FOUND;
        const same = ruleWithWords(rules, words);

        if (same !== undefined) return answeredBy(same);

        return keptAs(
          WORKSPACE_RULE_OUTCOME.PROPOSED,
          yield* insertRule({
            organizationId,
            text: words,
            state: WORKSPACE_RULE_STATE.PROPOSED,
            addedByUserId: null,
            ...from.value,
            pinnedAt: null,
            now: yield* DateTime.nowAsDate,
          }),
        );
      }),
    NOT_FOUND,
  );
}

export function editWorkspaceRule(
  organizationId: string,
  userId: string,
  id: string,
  text: string,
): WorkspaceRuleStoreEffect<
  WorkspaceRuleOutcome<
    | typeof WORKSPACE_RULE_OUTCOME.EDITED
    | typeof WORKSPACE_RULE_OUTCOME.ALREADY_PINNED
    | typeof WORKSPACE_RULE_OUTCOME.ALREADY_PROPOSED,
    typeof WORKSPACE_RULE_OUTCOME.TEXT_OUT_OF_BOUNDS | typeof WORKSPACE_RULE_OUTCOME.NOT_FOUND
  >
> {
  const bounded = boundedText(text);

  if (Option.isNone(bounded)) return Effect.succeed(TEXT_OUT_OF_BOUNDS);

  if (!isWireUuid(id)) return Effect.succeed(NOT_FOUND);
  const words = bounded.value;

  return inLockedWorkspace(
    organizationId,
    (rules) =>
      Effect.gen(function* () {
        const target = rules.find((rule) => rule.id === id);

        if (target === undefined) return NOT_FOUND;

        if (target.text === words) return { kind: WORKSPACE_RULE_OUTCOME.EDITED, rule: target };

        const same = ruleWithWords(rules, words, id);

        if (same !== undefined) return answeredBy(same);

        return keptAs(
          WORKSPACE_RULE_OUTCOME.EDITED,
          yield* updateRuleText({
            organizationId,
            id,
            text: words,
            editedByUserId: userId,
            now: yield* DateTime.nowAsDate,
          }),
        );
      }),
    NOT_FOUND,
  );
}

export function approveWorkspaceRule(
  organizationId: string,
  userId: string,
  id: string,
  text?: string,
): WorkspaceRuleStoreEffect<
  WorkspaceRuleOutcome<
    typeof WORKSPACE_RULE_OUTCOME.PINNED | typeof WORKSPACE_RULE_OUTCOME.ALREADY_PINNED
  >
> {
  if (!isWireUuid(id)) return Effect.succeed(NOT_FOUND);

  return inLockedWorkspace(
    organizationId,
    (rules) =>
      Effect.gen(function* () {
        const proposal = rules.find(
          (rule) => rule.id === id && rule.state === WORKSPACE_RULE_STATE.PROPOSED,
        );

        if (proposal === undefined) return NOT_FOUND;
        const bounded = boundedText(text ?? proposal.text);

        if (Option.isNone(bounded)) return TEXT_OUT_OF_BOUNDS;
        const words = bounded.value;
        const same = ruleWithWords(stateOf(rules, WORKSPACE_RULE_STATE.PINNED), words);

        if (same !== undefined) {
          const dropped = yield* deleteRule({ organizationId, id });

          return {
            kind: WORKSPACE_RULE_OUTCOME.ALREADY_PINNED,
            rule: same,
            ...Option.match(dropped, {
              onNone: () => undefined,
              onSome: ({ txid }) => ({ txid }),
            }),
          };
        }

        if (pinnedCount(rules) >= WORKSPACE_RULE_BOUNDS.MAX_PINNED) return FULL;
        const now = yield* DateTime.nowAsDate;

        return keptAs(
          WORKSPACE_RULE_OUTCOME.PINNED,
          yield* pinProposedRule({
            organizationId,
            id,
            text: words,
            addedByUserId: userId,
            pinnedAt: nextPinAt(rules, now),
            now,
          }),
        );
      }),
    NOT_FOUND,
  );
}

function removeRule(
  organizationId: string,
  id: string,
  only: WorkspaceRuleState | undefined,
): WorkspaceRuleStoreEffect<
  WorkspaceRuleOutcome<
    typeof WORKSPACE_RULE_OUTCOME.REMOVED,
    typeof WORKSPACE_RULE_OUTCOME.NOT_FOUND
  >
> {
  if (!isWireUuid(id)) return Effect.succeed(NOT_FOUND);

  return inLockedWorkspace(
    organizationId,
    (rules) =>
      Effect.gen(function* () {
        const found = rules.find(
          (rule) => rule.id === id && (only === undefined || rule.state === only),
        );

        if (found === undefined) return NOT_FOUND;

        return keptAs(WORKSPACE_RULE_OUTCOME.REMOVED, yield* deleteRule({ organizationId, id }));
      }),
    NOT_FOUND,
  );
}

export function deleteWorkspaceRule(organizationId: string, id: string) {
  return removeRule(organizationId, id, undefined);
}

export function dismissWorkspaceRule(organizationId: string, id: string) {
  return removeRule(organizationId, id, WORKSPACE_RULE_STATE.PROPOSED);
}
