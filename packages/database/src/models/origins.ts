import { and, asc, eq, isNotNull, type SQL, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import {
  ORIGIN_KIND,
  ORIGIN_LINK_HOW,
  ORIGIN_SUBJECT,
  type OriginLinkHow,
} from "../origin-vocabulary.js";
import { origin, originLink } from "../schemas/origin.js";
import { workspaceReachableBy } from "./workspace-store.js";

type OriginsEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export type OriginSource =
  | {
      readonly kind: typeof ORIGIN_KIND.MEMBER_MESSAGE;
      readonly managerId: string;
      readonly chatId: string;
    }
  | {
      readonly kind: typeof ORIGIN_KIND.SLACK_MESSAGE;
      readonly channel: string;
      readonly ts: string;
    }
  | { readonly kind: typeof ORIGIN_KIND.AUTOMATION_RUN; readonly runId: string }
  | { readonly kind: typeof ORIGIN_KIND.INITIATIVE; readonly agentId: string };

export type OriginSubject =
  | { readonly kind: typeof ORIGIN_SUBJECT.TASK; readonly taskId: string }
  | { readonly kind: typeof ORIGIN_SUBJECT.AGENT; readonly agentId: string }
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
  readonly workspaceId: string;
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

const SubjectOriginRowSchema = Schema.Struct({
  id: Schema.String,
  workspaceId: Schema.String,
  requesterUserId: Schema.NullOr(Schema.String),
  how: Schema.Literals(Object.values(ORIGIN_LINK_HOW)),
  source: SourceColumnsSchema,
});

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

function sourceOf(columns: typeof SourceColumnsSchema.Type): OriginSource {
  switch (columns.kind) {
    case ORIGIN_KIND.MEMBER_MESSAGE:
      return { kind: columns.kind, managerId: columns.agentId, chatId: columns.chatId };
    case ORIGIN_KIND.SLACK_MESSAGE:
      return { kind: columns.kind, channel: columns.slackChannel, ts: columns.slackTs };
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
      return eq(originLink.inboxMessageId, subject.messageId);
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
        target: [originLink.inboxMessageId, originLink.originId],
        where: isNotNull(originLink.inboxMessageId),
      };
    case ORIGIN_SUBJECT.RUN:
      return {
        target: [originLink.automationRunId, originLink.originId],
        where: isNotNull(originLink.automationRunId),
      };
  }
}

function sameSource(workspaceId: string, source: OriginSource): SQL {
  switch (source.kind) {
    case ORIGIN_KIND.MEMBER_MESSAGE:
      return sql`${eq(origin.agentId, source.managerId)} and ${eq(origin.chatId, source.chatId)}`;
    case ORIGIN_KIND.SLACK_MESSAGE:
      return sql`${eq(origin.organizationId, workspaceId)} and ${eq(origin.slackChannel, source.channel)} and ${eq(origin.slackTs, source.ts)}`;
    case ORIGIN_KIND.AUTOMATION_RUN:
      return eq(origin.automationRunId, source.runId);
    case ORIGIN_KIND.INITIATIVE:
      return sql`false`;
  }
}

const insertOrigin = (written: NewOrigin) =>
  Database.use((db) =>
    db
      .insert(origin)
      .values({
        organizationId: written.workspaceId,
        kind: written.source.kind,
        requesterUserId: written.requesterUserId,
        ...sourceColumns(written.source),
      })
      .onConflictDoNothing()
      .returning({ id: origin.id }),
  );

const findStandingOrigin = (written: NewOrigin) =>
  Database.use((db) =>
    db
      .select({ id: origin.id })
      .from(origin)
      .where(
        and(eq(origin.kind, written.source.kind), sameSource(written.workspaceId, written.source)),
      )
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

const findSubjectOrigins = (userId: string, subject: OriginSubject) =>
  SqlSchema.findAll({
    Request: Schema.Void,
    Result: SubjectOriginRowSchema,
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
          .where(and(subjectIs(subject), workspaceReachableBy(userId, origin.organizationId)))
          .orderBy(asc(originLink.position)),
      ),
  })(undefined);

export function recordOrigin(written: NewOrigin): OriginsEffect<string> {
  return Effect.gen(function* () {
    const [inserted] = yield* insertOrigin(written);

    if (inserted !== undefined) return inserted.id;
    const [standing] = yield* findStandingOrigin(written);

    if (standing === undefined) return yield* Effect.die("the conflicting origin is gone");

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

export function readSubjectOrigins(
  userId: string,
  subject: OriginSubject,
): OriginsEffect<readonly SubjectOrigin[]> {
  return Effect.map(findSubjectOrigins(userId, subject), (rows) =>
    rows.map((row) => ({ ...row, source: sourceOf(row.source) })),
  );
}
