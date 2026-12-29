import {
  holdsFileTooLarge,
  INSTALLED_SKILL_LINK,
  INSTALLED_SKILL_MAIN_FILE,
  INSTALLED_SKILL_REFUSAL,
  INSTALLED_SKILL_SCOPE,
  type InstalledSkillRefusal,
  type InstalledSkillSource,
  installedSkillScopeSchema,
  installedSkillSourceSchema,
} from "@repo/features/installed-skill-wire";
import { and, asc, eq, exists, isNotNull, lt, or, type SQL, sql } from "drizzle-orm";
import { Data, DateTime, type Duration, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, inTransaction, queryBuilder } from "../core/query.js";
import { findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { member } from "../schemas/auth.js";
import { installedSkill, installedSkillFile } from "../schemas/installed-skill.js";
import type { TaskStoreEffect, TaskStoreFailure } from "./task-store.js";
import { managingRole } from "./workspace-store.js";

export class InstalledSkillNameTaken extends Data.TaggedError("InstalledSkillNameTaken")<{
  readonly name: string;
}> {}

export class InstalledSkillFilesRefused extends Data.TaggedError("InstalledSkillFilesRefused")<{
  readonly reason: InstalledSkillRefusal;
}> {}

const INSTALLED_SKILL_ROW_DECODERS = {
  source: installedSkillSourceSchema,
};

export type InstalledSkill = RowOf<typeof findOffered>;

export type WrittenSkill = RowOf<typeof insertSkill>;

const INSTALLED_SKILL_COLUMNS = {
  id: installedSkill.id,
  ownerUserId: installedSkill.ownerUserId,
  installedByUserId: installedSkill.installedByUserId,
  organizationId: installedSkill.organizationId,
  scope: installedSkill.scope,
  name: installedSkill.name,
  description: installedSkill.description,
  userInvocable: installedSkill.userInvocable,
  source: installedSkill.source,
  createdAt: installedSkill.createdAt,
  updatedAt: installedSkill.updatedAt,
};

const WRITTEN_SKILL_COLUMNS = { ...INSTALLED_SKILL_COLUMNS, ...TXID_RETURNING };

export type InstalledSkillFile = typeof InstalledSkillFileSchema.Type;

export interface InstalledSkillWithFiles extends InstalledSkill {
  readonly files: readonly InstalledSkillFile[];
}

export interface InstalledSkillRead extends InstalledSkill {
  readonly skillFile: Uint8Array;
  readonly files: readonly { readonly path: string; readonly bytes: number }[];
}

export type InstalledSkillOwner =
  | { readonly scope: typeof INSTALLED_SKILL_SCOPE.PERSONAL }
  | { readonly scope: typeof INSTALLED_SKILL_SCOPE.WORKSPACE; readonly organizationId: string };

export interface NewInstalledSkill {
  readonly owner: InstalledSkillOwner;
  readonly name: string;
  readonly description: string;
  readonly userInvocable: boolean;
  readonly source: InstalledSkillSource;
  readonly linkedThrough?: string;
  readonly files: readonly InstalledSkillFile[];
}

const INSTALLED_SKILL_ACCESS = {
  READ: "read",
  MANAGE: "manage",
} as const;

type InstalledSkillAccess = (typeof INSTALLED_SKILL_ACCESS)[keyof typeof INSTALLED_SKILL_ACCESS];

function memberOf(
  userId: string,
  organizationId: string | typeof installedSkill.organizationId,
  managing = false,
): SQL {
  return exists(
    queryBuilder
      .select({ id: member.id })
      .from(member)
      .where(
        and(
          eq(member.organizationId, organizationId),
          eq(member.userId, userId),
          managing ? managingRole() : undefined,
        ),
      ),
  );
}

function ownPersonal(userId: string): SQL | undefined {
  return and(
    eq(installedSkill.scope, INSTALLED_SKILL_SCOPE.PERSONAL),
    eq(installedSkill.ownerUserId, userId),
  );
}

function allowedTo(userId: string, access: InstalledSkillAccess, id?: string): SQL | undefined {
  const workspace = installedSkill.organizationId;

  const rule =
    access === INSTALLED_SKILL_ACCESS.MANAGE
      ? or(
          and(eq(installedSkill.installedByUserId, userId), memberOf(userId, workspace)),
          memberOf(userId, workspace, true),
        )
      : memberOf(userId, workspace);

  return and(
    id === undefined ? undefined : eq(installedSkill.id, id),
    or(ownPersonal(userId), and(eq(installedSkill.scope, INSTALLED_SKILL_SCOPE.WORKSPACE), rule)),
  );
}

export function offeredIn(userId: string, organizationId: string | null): SQL | undefined {
  return or(
    ownPersonal(userId),
    organizationId === null
      ? undefined
      : and(
          eq(installedSkill.scope, INSTALLED_SKILL_SCOPE.WORKSPACE),
          eq(installedSkill.organizationId, organizationId),
          memberOf(userId, organizationId),
        ),
  );
}

const OFFERS_CONTENT = sql`${installedSkill.source} ->> 'link' is distinct from ${INSTALLED_SKILL_LINK.MISSING}`;

const OFFERED_ORDER = [
  sql`case when ${installedSkill.scope} = ${INSTALLED_SKILL_SCOPE.WORKSPACE} then 0 else 1 end`,
  asc(installedSkill.name),
];

function refusalOf(files: readonly InstalledSkillFile[]): Option.Option<InstalledSkillRefusal> {
  if (!files.some((file) => file.path === INSTALLED_SKILL_MAIN_FILE)) {
    return Option.some(INSTALLED_SKILL_REFUSAL.NO_SKILL_FILE);
  }

  if (holdsFileTooLarge(files.map((file) => file.bytes.byteLength))) {
    return Option.some(INSTALLED_SKILL_REFUSAL.TOO_LARGE);
  }

  return Option.none();
}

function checkedFiles(
  files: readonly InstalledSkillFile[],
): Effect.Effect<void, InstalledSkillFilesRefused> {
  return Option.match(refusalOf(files), {
    onNone: () => Effect.void,
    onSome: (reason) => Effect.fail(new InstalledSkillFilesRefused({ reason })),
  });
}

const findMembership = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select({ id: member.id })
        .from(member)
        .where(and(eq(member.organizationId, organizationId), eq(member.userId, userId))),
    ),
});

const insertSkill = findRows({
  Request: Schema.Struct({
    ownerUserId: Schema.NullOr(Schema.String),
    installedByUserId: Schema.String,
    organizationId: Schema.NullOr(Schema.String),
    scope: installedSkillScopeSchema,
    name: Schema.String,
    description: Schema.String,
    userInvocable: Schema.Boolean,
    source: installedSkillSourceSchema,
    linkOrganizationId: Schema.NullOr(Schema.String),
    now: Schema.Date,
  }),
  decode: INSTALLED_SKILL_ROW_DECODERS,
  execute: ({ now, ...row }) =>
    Database.use((db) =>
      db
        .insert(installedSkill)
        .values({
          ...row,
          linkCheckedAt: row.linkOrganizationId === null ? null : now,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning(WRITTEN_SKILL_COLUMNS),
    ),
});

const InstalledSkillFileSchema = Schema.Struct({ path: Schema.String, bytes: Schema.Uint8Array });

const insertFiles = SqlSchema.void({
  Request: Schema.Struct({
    skillId: Schema.String,
    files: Schema.Array(InstalledSkillFileSchema),
  }),
  execute: ({ skillId, files }) =>
    Database.use((db) =>
      db.insert(installedSkillFile).values(files.map((file) => ({ ...file, skillId }))),
    ),
});

const SKILL_FILE_COLUMNS = {
  ...INSTALLED_SKILL_COLUMNS,
  filePath: installedSkillFile.path,
  fileBytes: installedSkillFile.bytes,
};

const SKILL_FILE_SIZE_COLUMNS = {
  ...INSTALLED_SKILL_COLUMNS,
  filePath: installedSkillFile.path,
  fileSize: sql<number | null>`octet_length(${installedSkillFile.bytes})`,
  mainBytes: sql<Uint8Array | null>`case when ${installedSkillFile.path} = ${INSTALLED_SKILL_MAIN_FILE} then ${installedSkillFile.bytes} end`,
};

const findSkillWithFiles = findRows({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  decode: INSTALLED_SKILL_ROW_DECODERS,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select(SKILL_FILE_SIZE_COLUMNS)
        .from(installedSkill)
        .leftJoin(installedSkillFile, eq(installedSkillFile.skillId, installedSkill.id))
        .where(allowedTo(userId, INSTALLED_SKILL_ACCESS.READ, id))
        .orderBy(asc(installedSkillFile.path)),
    ),
});

const findOffered = findRows({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  decode: INSTALLED_SKILL_ROW_DECODERS,
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select(INSTALLED_SKILL_COLUMNS)
        .from(installedSkill)
        .where(and(offeredIn(userId, organizationId), OFFERS_CONTENT))
        .orderBy(...OFFERED_ORDER),
    ),
});

const findOfferedWithFiles = findRows({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.NullOr(Schema.String) }),
  decode: INSTALLED_SKILL_ROW_DECODERS,
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select(SKILL_FILE_COLUMNS)
        .from(installedSkill)
        .leftJoin(installedSkillFile, eq(installedSkillFile.skillId, installedSkill.id))
        .where(and(offeredIn(userId, organizationId), OFFERS_CONTENT))
        .orderBy(...OFFERED_ORDER, asc(installedSkill.id), asc(installedSkillFile.path)),
    ),
});

const removeSkill = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  Result: TxidRowSchema,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .delete(installedSkill)
        .where(allowedTo(userId, INSTALLED_SKILL_ACCESS.MANAGE, id))
        .returning(TXID_RETURNING),
    ),
});

const findManaged = findRows({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  decode: INSTALLED_SKILL_ROW_DECODERS,
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .select(INSTALLED_SKILL_COLUMNS)
        .from(installedSkill)
        .where(allowedTo(userId, INSTALLED_SKILL_ACCESS.MANAGE, id))
        .for("update"),
    ),
});

const findNameHolder = SqlSchema.findAll({
  Request: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    scope: installedSkillScopeSchema,
    ownerUserId: Schema.NullOr(Schema.String),
    organizationId: Schema.NullOr(Schema.String),
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ id, name, scope, ownerUserId, organizationId }) =>
    Database.use((db) =>
      db
        .select({ id: installedSkill.id })
        .from(installedSkill)
        .where(
          and(
            eq(installedSkill.scope, scope),
            eq(installedSkill.name, name),
            sql`${installedSkill.id} <> ${id}`,
            scope === INSTALLED_SKILL_SCOPE.PERSONAL
              ? eq(installedSkill.ownerUserId, ownerUserId ?? "")
              : eq(installedSkill.organizationId, organizationId ?? ""),
          ),
        ),
    ),
});

const updateSkill = findRows({
  Request: Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    description: Schema.String,
    userInvocable: Schema.Boolean,
    source: installedSkillSourceSchema,
    now: Schema.Date,
  }),
  decode: INSTALLED_SKILL_ROW_DECODERS,
  execute: ({ id, now, ...row }) =>
    Database.use((db) =>
      db
        .update(installedSkill)
        .set({ ...row, linkOrganizationId: null, linkCheckedAt: null, updatedAt: now })
        .where(eq(installedSkill.id, id))
        .returning(WRITTEN_SKILL_COLUMNS),
    ),
});

const removeFiles = SqlSchema.void({
  Request: Schema.Struct({ skillId: Schema.String }),
  execute: ({ skillId }) =>
    Database.use((db) =>
      db.delete(installedSkillFile).where(eq(installedSkillFile.skillId, skillId)),
    ),
});

function groupedFiles(
  rows: readonly RowOf<typeof findOfferedWithFiles>[],
): readonly InstalledSkillWithFiles[] {
  const skills = new Map<string, { skill: InstalledSkill; files: InstalledSkillFile[] }>();

  for (const { filePath, fileBytes, ...skill } of rows) {
    const held = skills.get(skill.id) ?? { skill, files: [] };

    if (filePath !== null && fileBytes !== null)
      held.files.push({ path: filePath, bytes: fileBytes });
    skills.set(skill.id, held);
  }

  return [...skills.values()].map(({ skill, files }) => ({ ...skill, files }));
}

export function listInstalledSkills(
  db: MemberDatabase,
  workspaceId: string,
): TaskStoreEffect<readonly InstalledSkill[]> {
  return findOffered({ userId: db.userId, organizationId: workspaceId });
}

export function readInstalledSkill(
  db: MemberDatabase,
  id: string,
): TaskStoreEffect<Option.Option<InstalledSkillRead>> {
  return Effect.map(findSkillWithFiles({ userId: db.userId, id }), (rows) => {
    const [first] = rows;

    if (first === undefined) return Option.none();
    const { filePath: _path, fileSize: _size, mainBytes: _main, ...skill } = first;

    const files = rows.flatMap((row) =>
      row.filePath === null || row.fileSize === null
        ? []
        : [{ path: row.filePath, bytes: row.fileSize }],
    );

    const main = rows.find((row) => row.mainBytes !== null)?.mainBytes ?? new Uint8Array();

    return Option.some({ ...skill, skillFile: main, files });
  });
}

export function installSkill(
  db: MemberDatabase,
  made: NewInstalledSkill,
): Effect.Effect<
  Option.Option<WrittenSkill>,
  TaskStoreFailure | InstalledSkillNameTaken | InstalledSkillFilesRefused,
  DatabaseServices
> {
  const { userId } = db;

  return Effect.gen(function* () {
    yield* checkedFiles(made.files);

    const organizationId =
      made.owner.scope === INSTALLED_SKILL_SCOPE.WORKSPACE ? made.owner.organizationId : null;

    return yield* inTransaction(
      Effect.gen(function* () {
        if (organizationId !== null) {
          const membership = yield* findMembership({ userId, organizationId });

          if (membership.length === 0) return Option.none();
        }

        const now = yield* DateTime.nowAsDate;

        const [row] = yield* insertSkill({
          ownerUserId: organizationId === null ? userId : null,
          installedByUserId: userId,
          organizationId,
          scope: made.owner.scope,
          name: made.name,
          description: made.description,
          userInvocable: made.userInvocable,
          source: made.source,
          linkOrganizationId: made.linkedThrough ?? null,
          now,
        });

        if (row === undefined) return yield* new InstalledSkillNameTaken({ name: made.name });
        yield* insertFiles({ skillId: row.id, files: made.files });

        return Option.some(row);
      }),
    );
  });
}

export type InstalledSkillChange = Omit<NewInstalledSkill, "owner" | "linkedThrough">;

export function updateInstalledSkill(
  db: MemberDatabase,
  id: string,
  change: InstalledSkillChange,
): Effect.Effect<
  Option.Option<WrittenSkill>,
  TaskStoreFailure | InstalledSkillNameTaken | InstalledSkillFilesRefused,
  DatabaseServices
> {
  return Effect.gen(function* () {
    yield* checkedFiles(change.files);

    return yield* inTransaction(
      Effect.gen(function* () {
        const [held] = yield* findManaged({ userId: db.userId, id });

        if (held === undefined) return Option.none();
        const holders = yield* findNameHolder({ ...held, name: change.name });

        if (holders.length > 0) return yield* new InstalledSkillNameTaken({ name: change.name });
        const now = yield* DateTime.nowAsDate;

        const [row] = yield* updateSkill({
          id,
          name: change.name,
          description: change.description,
          userInvocable: change.userInvocable,
          source: change.source,
          now,
        });

        if (row === undefined) return Option.none();
        yield* removeFiles({ skillId: id });
        yield* insertFiles({ skillId: id, files: change.files });

        return Option.some(row);
      }),
    );
  });
}

const findLinked = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.NullOr(Schema.String) }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select({ id: installedSkill.id })
        .from(installedSkill)
        .where(and(offeredIn(userId, organizationId), isNotNull(installedSkill.linkOrganizationId)))
        .limit(1),
    ),
});

export function holdsSkillLinks(
  db: MemberDatabase,
  workspaceId: string | null,
): TaskStoreEffect<boolean> {
  return Effect.map(
    findLinked({ userId: db.userId, organizationId: workspaceId }),
    (rows) => rows.length > 0,
  );
}

const claimLinks = findRows({
  Request: Schema.Struct({
    userId: Schema.String,
    organizationId: Schema.NullOr(Schema.String),
    before: Schema.Date,
    now: Schema.Date,
  }),
  decode: INSTALLED_SKILL_ROW_DECODERS,
  execute: ({ userId, organizationId, before, now }) =>
    Database.use((db) =>
      db
        .update(installedSkill)
        .set({ linkCheckedAt: now })
        .where(
          and(
            offeredIn(userId, organizationId),
            isNotNull(installedSkill.linkOrganizationId),
            lt(installedSkill.linkCheckedAt, before),
          ),
        )
        .returning({
          id: installedSkill.id,
          scope: installedSkill.scope,
          source: installedSkill.source,
          linkOrganizationId: installedSkill.linkOrganizationId,
        }),
    ),
});

export type ClaimedSkillLink = RowOf<typeof claimLinks>;

export function claimStaleSkillLinks(
  db: MemberDatabase,
  workspaceId: string | null,
  staleAfter: Duration.Duration,
): TaskStoreEffect<readonly ClaimedSkillLink[]> {
  return Effect.gen(function* () {
    const now = yield* DateTime.now;

    return yield* claimLinks({
      userId: db.userId,
      organizationId: workspaceId,
      before: DateTime.toDate(DateTime.subtractDuration(now, staleAfter)),
      now: DateTime.toDate(now),
    });
  });
}

function linkReadBy(userId: string, id: string): SQL | undefined {
  return and(
    allowedTo(userId, INSTALLED_SKILL_ACCESS.READ, id),
    isNotNull(installedSkill.linkOrganizationId),
  );
}

const refreshLink = SqlSchema.findAll({
  Request: Schema.Struct({
    userId: Schema.String,
    id: Schema.String,
    description: Schema.String,
    userInvocable: Schema.Boolean,
    source: installedSkillSourceSchema,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ userId, id, now, ...row }) =>
    Database.use((db) =>
      db
        .update(installedSkill)
        .set({ ...row, updatedAt: now })
        .where(linkReadBy(userId, id))
        .returning({ id: installedSkill.id }),
    ),
});

export function refreshSkillLink(
  db: MemberDatabase,
  id: string,
  read: Omit<InstalledSkillChange, "name">,
): TaskStoreEffect<void> {
  const { files, ...row } = read;

  return inTransaction(
    Effect.gen(function* () {
      const now = yield* DateTime.nowAsDate;
      const written = yield* refreshLink({ ...row, userId: db.userId, id, now });

      if (written.length === 0) return;
      yield* removeFiles({ skillId: id });
      yield* insertFiles({ skillId: id, files });
    }),
  );
}

const loseLink = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, id: Schema.String }),
  execute: ({ userId, id }) =>
    Database.use((db) =>
      db
        .update(installedSkill)
        .set({
          source: sql`${installedSkill.source} || jsonb_build_object('link', ${INSTALLED_SKILL_LINK.MISSING}::text)`,
        })
        .where(and(linkReadBy(userId, id), OFFERS_CONTENT)),
    ),
});

export function loseSkillLink(db: MemberDatabase, id: string): TaskStoreEffect<void> {
  return loseLink({ userId: db.userId, id });
}

export function removeInstalledSkill(
  db: MemberDatabase,
  id: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(removeSkill({ userId: db.userId, id }), (rows) =>
    Option.map(Option.fromUndefinedOr(rows[0]), (removed) => removed.txid),
  );
}

export function sessionInstalledSkills(
  db: MemberDatabase,
  workspaceId: string | null,
): TaskStoreEffect<readonly InstalledSkillWithFiles[]> {
  return Effect.map(
    findOfferedWithFiles({ userId: db.userId, organizationId: workspaceId }),
    groupedFiles,
  );
}

export function manageableBy(userId: string): SQL<boolean> {
  return sql<boolean>`coalesce(${allowedTo(userId, INSTALLED_SKILL_ACCESS.MANAGE)}, false)`;
}
