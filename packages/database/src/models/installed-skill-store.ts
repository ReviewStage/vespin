import {
  holdsFileTooLarge,
  INSTALLED_SKILL_MAIN_FILE,
  INSTALLED_SKILL_REFUSAL,
  INSTALLED_SKILL_SCOPE,
  type InstalledSkillRefusal,
  type InstalledSkillSource,
  installedSkillScopeSchema,
  installedSkillSourceSchema,
} from "@repo/features/installed-skill-wire";
import { and, asc, eq, exists, isNull, or, type SQL, sql } from "drizzle-orm";
import { Data, DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, inTransaction, queryBuilder } from "../core/query.js";
import { findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { member } from "../schemas/auth.js";
import { installedSkill, installedSkillFile } from "../schemas/installed-skill.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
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

export interface InstalledSkillFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}

export type StoredSkillFile = typeof StoredSkillFileSchema.Type;

export type SkillFileBody =
  | { readonly blobKey: string }
  | { readonly blobKey: null; readonly bytes: Uint8Array };

export interface InstalledSkillWithFiles extends InstalledSkill {
  readonly files: readonly { readonly path: string; readonly body: SkillFileBody }[];
}

export interface InstalledSkillRead extends InstalledSkill {
  readonly skillFile: Option.Option<SkillFileBody>;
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
  readonly files: readonly StoredSkillFile[];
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
    now: Schema.Date,
  }),
  decode: INSTALLED_SKILL_ROW_DECODERS,
  execute: ({ now, ...row }) =>
    Database.use((db) =>
      db
        .insert(installedSkill)
        .values({ ...row, createdAt: now, updatedAt: now })
        .onConflictDoNothing()
        .returning(WRITTEN_SKILL_COLUMNS),
    ),
});

const StoredSkillFileSchema = Schema.Struct({
  path: Schema.String,
  bytes: Schema.Uint8Array,
  blobKey: Schema.String,
});

const insertFiles = SqlSchema.void({
  Request: Schema.Struct({
    skillId: Schema.String,
    files: Schema.Array(StoredSkillFileSchema),
  }),
  execute: ({ skillId, files }) =>
    Database.use((db) =>
      db
        .insert(installedSkillFile)
        .values(files.map((file) => ({ ...file, byteCount: file.bytes.byteLength, skillId }))),
    ),
});

const uncopiedBytes = sql<Uint8Array | null>`case when ${installedSkillFile.blobKey} is null then ${installedSkillFile.bytes} end`;

const SKILL_FILE_COLUMNS = {
  ...INSTALLED_SKILL_COLUMNS,
  filePath: installedSkillFile.path,
  fileBlobKey: installedSkillFile.blobKey,
  fileBytes: uncopiedBytes,
};

const SKILL_FILE_SIZE_COLUMNS = {
  ...INSTALLED_SKILL_COLUMNS,
  filePath: installedSkillFile.path,
  fileSize: sql<
    number | null
  >`coalesce(${installedSkillFile.byteCount}, octet_length(${installedSkillFile.bytes}))`,
  fileBlobKey: installedSkillFile.blobKey,
  mainBytes: sql<Uint8Array | null>`case when ${installedSkillFile.path} = ${INSTALLED_SKILL_MAIN_FILE} then ${uncopiedBytes} end`,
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
        .where(offeredIn(userId, organizationId))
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
        .where(offeredIn(userId, organizationId))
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
        .set({ ...row, updatedAt: now })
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

function bodyOf(blobKey: string | null, bytes: Uint8Array | null): SkillFileBody | undefined {
  if (blobKey !== null) return { blobKey };

  return bytes === null ? undefined : { blobKey, bytes };
}

function groupedFiles(
  rows: readonly RowOf<typeof findOfferedWithFiles>[],
): readonly InstalledSkillWithFiles[] {
  const skills = new Map<
    string,
    { skill: InstalledSkill; files: { path: string; body: SkillFileBody }[] }
  >();

  for (const { filePath, fileBlobKey, fileBytes, ...skill } of rows) {
    const held = skills.get(skill.id) ?? { skill, files: [] };
    const body = bodyOf(fileBlobKey, fileBytes);

    if (filePath !== null && body !== undefined) held.files.push({ path: filePath, body });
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

    const {
      filePath: _path,
      fileSize: _size,
      fileBlobKey: _key,
      mainBytes: _main,
      ...skill
    } = first;

    const files = rows.flatMap((row) =>
      row.filePath === null || row.fileSize === null
        ? []
        : [{ path: row.filePath, bytes: row.fileSize }],
    );

    const main = rows.find((row) => row.filePath === INSTALLED_SKILL_MAIN_FILE);

    const skillFile = Option.fromUndefinedOr(
      main === undefined ? undefined : bodyOf(main.fileBlobKey, main.mainBytes),
    );

    return Option.some({ ...skill, skillFile, files });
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
          now,
        });

        if (row === undefined) return yield* new InstalledSkillNameTaken({ name: made.name });
        yield* insertFiles({ skillId: row.id, files: made.files });

        return Option.some(row);
      }),
    );
  });
}

export type InstalledSkillChange = Omit<NewInstalledSkill, "owner">;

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

    return yield* deletingAttachments(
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

export function removeInstalledSkill(
  db: MemberDatabase,
  id: string,
): TaskStoreEffect<Option.Option<string>> {
  return Effect.map(deletingAttachments(removeSkill({ userId: db.userId, id })), (rows) =>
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

export interface UncopiedSkillFile {
  readonly id: string;
  readonly bytes: Uint8Array;
}

export function readUncopiedSkillFiles(
  limit: number,
): TaskStoreEffect<readonly UncopiedSkillFile[]> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ id: installedSkillFile.id, bytes: installedSkillFile.bytes })
        .from(installedSkillFile)
        .where(isNull(installedSkillFile.blobKey))
        .orderBy(asc(installedSkillFile.id))
        .limit(limit),
    ),
    (rows) => rows.flatMap(({ id, bytes }) => (bytes === null ? [] : [{ id, bytes }])),
  );
}

export function nameSkillFileBlob(id: string, blobKey: string): TaskStoreEffect<void> {
  return Effect.asVoid(
    Database.use((db) =>
      db
        .update(installedSkillFile)
        .set({ blobKey, byteCount: sql`octet_length(${installedSkillFile.bytes})` })
        .where(and(eq(installedSkillFile.id, id), isNull(installedSkillFile.blobKey))),
    ),
  );
}
