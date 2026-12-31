import type { OriginRun } from "@repo/features/agent-wire";
import type { Viewer } from "@repo/wire";
import {
  type AnyColumn,
  and,
  asc,
  eq,
  exists,
  isNotNull,
  isNull,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Data, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import { automationScope } from "../core/scope.js";
import { ORIGIN_KIND, ORIGIN_SUBJECT, type OriginLinkHow } from "../origin-vocabulary.js";
import { agentTable } from "../schemas/agent.js";
import { automation, automationRun } from "../schemas/automation.js";
import { origin, originLink } from "../schemas/origin.js";
import { task } from "../schemas/task.js";
import { repositoryIdNamed } from "./repository-ids.js";
import {
  agentReachableBy,
  agentVisibleTo,
  taskReachableBy,
  workspaceReachableBy,
} from "./workspace-store.js";

type OriginsEffect<A, E = never> = Effect.Effect<A, E | StoreFailure, DatabaseServices>;

type OriginSource =
  | {
      readonly kind: typeof ORIGIN_KIND.MEMBER_MESSAGE;
      readonly managerId: string;
      readonly chatId: string;
    }
  | {
      readonly kind: typeof ORIGIN_KIND.SLACK_MESSAGE;
      readonly workspaceId: string;
      readonly channel: string;
      readonly ts: string;
    }
  | { readonly kind: typeof ORIGIN_KIND.AUTOMATION_RUN; readonly runId: string }
  | { readonly kind: typeof ORIGIN_KIND.INITIATIVE; readonly agentId: string };

type ReadableSubject =
  | { readonly kind: typeof ORIGIN_SUBJECT.TASK; readonly taskId: string }
  | { readonly kind: typeof ORIGIN_SUBJECT.AGENT; readonly agentId: string };

export type OriginSubject =
  | ReadableSubject
  | {
      readonly kind: typeof ORIGIN_SUBJECT.PULL_REQUEST;
      readonly repository: string;
      readonly number: number;
    }
  | {
      readonly kind: typeof ORIGIN_SUBJECT.MESSAGE | typeof ORIGIN_SUBJECT.ASK;
      readonly messageId: string;
    }
  | { readonly kind: typeof ORIGIN_SUBJECT.RUN; readonly runId: string };

export interface NewOrigin {
  readonly source: OriginSource;
  readonly requesterUserId: string | null;
}

export interface OriginNamed {
  readonly originId: string;
  readonly how: OriginLinkHow;
}

export interface SubjectOrigin {
  readonly id: string;
  readonly workspaceId: string;
  readonly source: OriginSource;
  readonly requesterUserId: string | null;
  readonly how: OriginLinkHow;
}

export class OriginSourceGone extends Data.TaggedError("OriginSourceGone") {}

const sourceAgent = alias(agentTable, "origin_source_agent");

const trailCandidate = alias(agentTable, "trail_candidate");

const SourceColumnsSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(ORIGIN_KIND.MEMBER_MESSAGE),
    agentId: Schema.String,
    chatId: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal(ORIGIN_KIND.SLACK_MESSAGE),
    slackChannel: Schema.String,
    slackTs: Schema.String,
  }),
  Schema.Struct({
    kind: Schema.Literal(ORIGIN_KIND.AUTOMATION_RUN),
    automationRunId: Schema.String,
  }),
  Schema.Struct({ kind: Schema.Literal(ORIGIN_KIND.INITIATIVE), agentId: Schema.String }),
]);

const SUBJECT_ORIGIN_ROW_DECODERS = {
  source: SourceColumnsSchema,
};

const NO_SOURCE_COLUMNS = {
  agentId: null,
  chatId: null,
  slackChannel: null,
  slackTs: null,
  automationRunId: null,
};

const NO_SUBJECT_COLUMNS = {
  taskId: null,
  agentId: null,
  repository: null,
  pullRequestNumber: null,
  inboxMessageId: null,
  automationRunId: null,
};

function sourceColumns(source: OriginSource) {
  switch (source.kind) {
    case ORIGIN_KIND.MEMBER_MESSAGE:
      return { ...NO_SOURCE_COLUMNS, agentId: source.managerId, chatId: source.chatId };
    case ORIGIN_KIND.SLACK_MESSAGE:
      return { ...NO_SOURCE_COLUMNS, slackChannel: source.channel, slackTs: source.ts };
    case ORIGIN_KIND.AUTOMATION_RUN:
      return { ...NO_SOURCE_COLUMNS, automationRunId: source.runId };
    case ORIGIN_KIND.INITIATIVE:
      return { ...NO_SOURCE_COLUMNS, agentId: source.agentId };
  }
}

function sourceOf(workspaceId: string, columns: typeof SourceColumnsSchema.Type): OriginSource {
  switch (columns.kind) {
    case ORIGIN_KIND.MEMBER_MESSAGE:
      return { kind: columns.kind, managerId: columns.agentId, chatId: columns.chatId };
    case ORIGIN_KIND.SLACK_MESSAGE:
      return {
        kind: columns.kind,
        workspaceId,
        channel: columns.slackChannel,
        ts: columns.slackTs,
      };
    case ORIGIN_KIND.AUTOMATION_RUN:
      return { kind: columns.kind, runId: columns.automationRunId };
    case ORIGIN_KIND.INITIATIVE:
      return { kind: columns.kind, agentId: columns.agentId };
  }
}

function subjectColumns(subject: OriginSubject) {
  switch (subject.kind) {
    case ORIGIN_SUBJECT.TASK:
      return { ...NO_SUBJECT_COLUMNS, taskId: subject.taskId };
    case ORIGIN_SUBJECT.AGENT:
      return { ...NO_SUBJECT_COLUMNS, agentId: subject.agentId };
    case ORIGIN_SUBJECT.PULL_REQUEST:
      return {
        ...NO_SUBJECT_COLUMNS,
        repository: subject.repository.toLowerCase(),
        repositoryId: repositoryIdNamed(subject.repository),
        pullRequestNumber: subject.number,
      };
    case ORIGIN_SUBJECT.MESSAGE:
    case ORIGIN_SUBJECT.ASK:
      return { ...NO_SUBJECT_COLUMNS, inboxMessageId: subject.messageId };
    case ORIGIN_SUBJECT.RUN:
      return { ...NO_SUBJECT_COLUMNS, automationRunId: subject.runId };
  }
}

function subjectIs(subject: OriginSubject): SQL {
  switch (subject.kind) {
    case ORIGIN_SUBJECT.TASK:
      return eq(originLink.taskId, subject.taskId);
    case ORIGIN_SUBJECT.AGENT:
      return eq(originLink.agentId, subject.agentId);
    case ORIGIN_SUBJECT.PULL_REQUEST:
      return sql`${eq(originLink.repository, subject.repository.toLowerCase())} and ${eq(originLink.pullRequestNumber, subject.number)}`;
    case ORIGIN_SUBJECT.MESSAGE:
    case ORIGIN_SUBJECT.ASK:
      return sql`${eq(originLink.inboxMessageId, subject.messageId)} and ${eq(originLink.subjectKind, subject.kind)}`;
    case ORIGIN_SUBJECT.RUN:
      return eq(originLink.automationRunId, subject.runId);
  }
}

function linkedOnce(subject: OriginSubject) {
  switch (subject.kind) {
    case ORIGIN_SUBJECT.TASK:
      return {
        target: [originLink.taskId, originLink.originId],
        where: isNotNull(originLink.taskId),
      };
    case ORIGIN_SUBJECT.AGENT:
      return {
        target: [originLink.agentId, originLink.originId],
        where: isNotNull(originLink.agentId),
      };
    case ORIGIN_SUBJECT.PULL_REQUEST:
      return {
        target: [originLink.repository, originLink.pullRequestNumber, originLink.originId],
        where: isNotNull(originLink.pullRequestNumber),
      };
    case ORIGIN_SUBJECT.MESSAGE:
    case ORIGIN_SUBJECT.ASK:
      return {
        target: [originLink.inboxMessageId, originLink.subjectKind, originLink.originId],
        where: isNotNull(originLink.inboxMessageId),
      };
    case ORIGIN_SUBJECT.RUN:
      return {
        target: [originLink.automationRunId, originLink.originId],
        where: isNotNull(originLink.automationRunId),
      };
  }
}

function sameSource(source: OriginSource): SQL {
  switch (source.kind) {
    case ORIGIN_KIND.MEMBER_MESSAGE:
      return sql`${eq(origin.agentId, source.managerId)} and ${eq(origin.chatId, source.chatId)}`;
    case ORIGIN_KIND.SLACK_MESSAGE:
      return sql`${eq(origin.organizationId, source.workspaceId)} and ${eq(origin.slackChannel, source.channel)} and ${eq(origin.slackTs, source.ts)}`;
    case ORIGIN_KIND.AUTOMATION_RUN:
      return eq(origin.automationRunId, source.runId);
    case ORIGIN_KIND.INITIATIVE:
      return sql`false`;
  }
}

function subjectSeenBy(userId: string, subject: ReadableSubject): SQL {
  switch (subject.kind) {
    case ORIGIN_SUBJECT.TASK:
      return exists(
        queryBuilder
          .select({ one: task.id })
          .from(task)
          .where(and(eq(task.id, subject.taskId), taskReachableBy(userId))),
      );
    case ORIGIN_SUBJECT.AGENT:
      return exists(
        queryBuilder
          .select({ one: agentTable.id })
          .from(agentTable)
          .where(and(eq(agentTable.id, subject.agentId), agentVisibleTo(userId))),
      );
  }
}

function sourceReachedBy(userId: string): SQL {
  const agentReached = exists(
    queryBuilder
      .select({ one: sourceAgent.id })
      .from(sourceAgent)
      .where(and(eq(sourceAgent.id, origin.agentId), agentReachableBy(userId, sourceAgent))),
  );

  return sql`${workspaceReachableBy(userId, origin.organizationId)} and ${or(isNull(origin.agentId), agentReached)}`;
}

function trailNamesRequester(agentId: AnyColumn): SQL {
  return exists(
    queryBuilder
      .select({ one: originLink.id })
      .from(originLink)
      .innerJoin(origin, eq(origin.id, originLink.originId))
      .where(and(eq(originLink.agentId, agentId), isNotNull(origin.requesterUserId))),
  );
}

function requestersSeenBy(readerId: string): SQL<readonly string[]> {
  const named = queryBuilder
    .selectDistinct({ userId: origin.requesterUserId })
    .from(originLink)
    .innerJoin(origin, eq(origin.id, originLink.originId))
    .where(
      and(
        eq(originLink.agentId, agentTable.id),
        isNotNull(origin.requesterUserId),
        sourceReachedBy(readerId),
      ),
    );

  return sql<readonly string[]>`array(${named})`;
}

function agentsWorkingFor(userId: string, readerId: string) {
  const ownedUnasked = queryBuilder
    .select({ id: trailCandidate.id })
    .from(trailCandidate)
    .where(and(eq(trailCandidate.userId, userId), not(trailNamesRequester(trailCandidate.id))));

  const asked = queryBuilder
    .select({ id: originLink.agentId })
    .from(origin)
    .innerJoin(originLink, eq(originLink.originId, origin.id))
    .where(
      and(
        eq(origin.requesterUserId, userId),
        isNotNull(originLink.agentId),
        sourceReachedBy(readerId),
      ),
    );

  return sql`(${ownedUnasked} union ${asked})`;
}

function agentAskedBy(userId: string, readerId: string): SQL {
  return exists(
    queryBuilder
      .select({ one: originLink.id })
      .from(originLink)
      .innerJoin(origin, eq(origin.id, originLink.originId))
      .where(
        and(
          eq(originLink.agentId, agentTable.id),
          eq(origin.requesterUserId, userId),
          sourceReachedBy(readerId),
        ),
      ),
  );
}

const findAgentRequesters = findRows({
  Request: Schema.String,
  execute: (conversationId) =>
    Database.use((db) =>
      db
        .selectDistinct({ userId: sql<string>`${origin.requesterUserId}` })
        .from(agentTable)
        .innerJoin(originLink, eq(originLink.agentId, agentTable.id))
        .innerJoin(origin, eq(origin.id, originLink.originId))
        .where(
          and(eq(agentTable.conversationId, conversationId), isNotNull(origin.requesterUserId)),
        ),
    ),
});

const findAgentWorkspace = findRowOption({
  Request: Schema.String,
  execute: (agentId) =>
    Database.use((db) =>
      db
        .select({ workspaceId: agentTable.organizationId })
        .from(agentTable)
        .where(eq(agentTable.id, agentId)),
    ),
});

const findRunWorkspace = findRowOption({
  Request: Schema.String,
  execute: (runId) =>
    Database.use((db) =>
      db
        .select({ workspaceId: automation.organizationId })
        .from(automationRun)
        .innerJoin(automation, eq(automation.id, automationRun.automationId))
        .where(eq(automationRun.id, runId)),
    ),
});

const RunAutomationSchema = Schema.Struct({ automationId: Schema.String, name: Schema.String });

const findRunAutomation = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: RunAutomationSchema,
  execute: (runId) =>
    Database.use((db) =>
      db
        .select({ automationId: automation.id, name: automation.name })
        .from(automationRun)
        .innerJoin(automation, eq(automation.id, automationRun.automationId))
        .where(eq(automationRun.id, runId)),
    ),
});

function workspaceOf(source: OriginSource): OriginsEffect<Option.Option<string>> {
  const found = (row: Option.Option<RowOf<typeof findAgentWorkspace>>) =>
    Option.map(row, ({ workspaceId }) => workspaceId);

  switch (source.kind) {
    case ORIGIN_KIND.MEMBER_MESSAGE:
      return Effect.map(findAgentWorkspace(source.managerId), found);
    case ORIGIN_KIND.INITIATIVE:
      return Effect.map(findAgentWorkspace(source.agentId), found);
    case ORIGIN_KIND.AUTOMATION_RUN:
      return Effect.map(findRunWorkspace(source.runId), found);
    case ORIGIN_KIND.SLACK_MESSAGE:
      return Effect.succeed(Option.some(source.workspaceId));
  }
}

const insertOrigin = (written: NewOrigin, workspaceId: string) =>
  Database.use((db) =>
    db
      .insert(origin)
      .values({
        organizationId: workspaceId,
        kind: written.source.kind,
        requesterUserId: written.requesterUserId,
        ...sourceColumns(written.source),
      })
      .onConflictDoNothing()
      .returning({ id: origin.id }),
  );

const findStandingOrigin = (source: OriginSource) =>
  Database.use((db) =>
    db
      .select({ id: origin.id })
      .from(origin)
      .where(and(eq(origin.kind, source.kind), sameSource(source)))
      .limit(1),
  );

const insertLinks = (subject: OriginSubject, named: readonly OriginNamed[]) =>
  Database.use((db) =>
    db
      .insert(originLink)
      .values(
        named.map((link, index) => ({
          originId: link.originId,
          subjectKind: subject.kind,
          how: link.how,
          position: sql<number>`(select coalesce(max(${originLink.position}) + 1, 0) from ${originLink} where ${subjectIs(subject)}) + ${index}`,
          ...subjectColumns(subject),
        })),
      )
      .onConflictDoNothing(linkedOnce(subject)),
  );

const findSubjectOrigins = (subject: OriginSubject, seen: SQL | undefined) =>
  findRows({
    Request: Schema.Void,
    decode: SUBJECT_ORIGIN_ROW_DECODERS,
    execute: () =>
      Database.use((db) =>
        db
          .select({
            id: origin.id,
            workspaceId: origin.organizationId,
            requesterUserId: origin.requesterUserId,
            how: originLink.how,
            source: {
              kind: origin.kind,
              agentId: origin.agentId,
              chatId: origin.chatId,
              slackChannel: origin.slackChannel,
              slackTs: origin.slackTs,
              automationRunId: origin.automationRunId,
            },
          })
          .from(originLink)
          .innerJoin(origin, eq(origin.id, originLink.originId))
          .where(and(subjectIs(subject), seen))
          .orderBy(asc(originLink.position), asc(originLink.createdAt), asc(originLink.id)),
      ),
  })(undefined);

export function recordOrigin(written: NewOrigin): OriginsEffect<string, OriginSourceGone> {
  return Effect.gen(function* () {
    const workspaceId = yield* workspaceOf(written.source);

    if (Option.isNone(workspaceId)) return yield* new OriginSourceGone();
    const [inserted] = yield* insertOrigin(written, workspaceId.value);

    if (inserted !== undefined) return inserted.id;
    const [standing] = yield* findStandingOrigin(written.source);

    if (standing === undefined) return yield* new OriginSourceGone();

    return standing.id;
  });
}

export function linkOrigins(
  subject: OriginSubject,
  named: readonly OriginNamed[],
): OriginsEffect<void> {
  if (named.length === 0) return Effect.void;

  return Effect.asVoid(insertLinks(subject, named));
}

function subjectOriginsWhere(
  subject: OriginSubject,
  seen: SQL | undefined,
): OriginsEffect<readonly SubjectOrigin[]> {
  return Effect.map(findSubjectOrigins(subject, seen), (rows) =>
    rows.map((row) => ({ ...row, source: sourceOf(row.workspaceId, row.source) })),
  );
}

export function readSubjectOrigins(
  userId: string,
  subject: ReadableSubject,
): OriginsEffect<readonly SubjectOrigin[]> {
  return subjectOriginsWhere(subject, and(subjectSeenBy(userId, subject), sourceReachedBy(userId)));
}

export function readAgentOriginsUngated(agentId: string): OriginsEffect<readonly SubjectOrigin[]> {
  return subjectOriginsWhere({ kind: ORIGIN_SUBJECT.AGENT, agentId }, undefined);
}

export function readRunOriginsUngated(runId: string): OriginsEffect<readonly SubjectOrigin[]> {
  return subjectOriginsWhere({ kind: ORIGIN_SUBJECT.RUN, runId }, undefined);
}

export function readOriginRunAutomation(
  runId: string,
): OriginsEffect<Option.Option<typeof RunAutomationSchema.Type>> {
  return findRunAutomation(runId);
}

export function originRunReachedBy(
  viewer: Viewer,
  subject: typeof originLink.agentId | typeof originLink.taskId,
  subjectId: AnyColumn,
): SQL<OriginRun | null> {
  const first = queryBuilder
    .select({
      run: sql`case when ${automation.id} is not null then jsonb_build_object(
        'runId', ${automationRun.id},
        'automationId', ${automation.id},
        'name', ${automation.name},
        'firedAt', floor(extract(epoch from ${automationRun.firedAt}) * 1000)
      ) end`,
    })
    .from(originLink)
    .innerJoin(origin, eq(origin.id, originLink.originId))
    .leftJoin(automationRun, eq(automationRun.id, origin.automationRunId))
    .leftJoin(
      automation,
      and(eq(automation.id, automationRun.automationId), automationScope(viewer)),
    )
    .where(eq(subject, subjectId))
    .orderBy(asc(originLink.position), asc(originLink.createdAt), asc(originLink.id))
    .limit(1);

  return sql<OriginRun | null>`(${first})`;
}

export function agentWorksForSeenBy(readerId: string): SQL<readonly string[]> {
  return sql<
    readonly string[]
  >`case when ${trailNamesRequester(agentTable.id)} then ${requestersSeenBy(readerId)} when ${agentTable.userId} is null then array[]::text[] else array[${agentTable.userId}] end`;
}

export function agentWorksFor(userId: string, readerId: string): SQL {
  return sql`${agentTable.id} in ${agentsWorkingFor(userId, readerId)}`;
}

export function agentRowWorksFor(userId: string, readerId: string): SQL {
  return sql`((${eq(agentTable.userId, userId)} and ${not(trailNamesRequester(agentTable.id))}) or ${agentAskedBy(userId, readerId)})`;
}

export function listAgentRequesters(conversationId: string): OriginsEffect<readonly string[]> {
  return Effect.map(findAgentRequesters(conversationId), (rows) => rows.map((row) => row.userId));
}
