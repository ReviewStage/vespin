import { Database } from "@repo/database/core/query";
import type { WorkspaceStoreEffect } from "@repo/database/models/workspace-store";
import { member, user } from "@repo/database/schemas/auth";
import { pictureOf } from "@repo/features/account-picture";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { ROLE_ORDER, roleOf } from "@repo/features/workspace-wire";
import { asc, eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";

export const MEMBER_COLUMNS = {
  id: member.id,
  userId: user.id,
  name: user.name,
  email: user.email,
  role: member.role,
  image: user.image,
} as const;

const findMembers = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({
    userId: Schema.String,
    name: Schema.String,
    email: Schema.String,
    role: Schema.String,
    image: Schema.NullOr(Schema.String),
  }),
  execute: (organizationId) =>
    Database.use((db) =>
      db
        .select(MEMBER_COLUMNS)
        .from(member)
        .innerJoin(user, eq(user.id, member.userId))
        .where(eq(member.organizationId, organizationId))
        .orderBy(asc(user.name), asc(user.id)),
    ),
});

export function listMembers(
  organizationId: string,
): WorkspaceStoreEffect<readonly WorkspaceMember[]> {
  return Effect.map(findMembers(organizationId), (rows) => {
    const members = rows.map(
      ({ image, ...row }): WorkspaceMember => ({
        ...row,
        role: roleOf(row.role),
        ...pictureOf(image),
      }),
    );

    return ROLE_ORDER.flatMap((role) => members.filter((one) => one.role === role));
  });
}
