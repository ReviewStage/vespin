import { type DB, drizzleAdapter } from "@better-auth/drizzle-adapter";
import * as schema from "@repo/database/schemas/auth";
import type { BetterAuthOptions } from "better-auth";
import { drizzle, type NodePgClient } from "drizzle-orm/node-postgres";
import { Schema } from "effect";
import type { Pool, PoolClient } from "pg";
import { getPool } from "../db/index.js";

const MEMBER_MODEL = "member";

const isMembershipConflict = Schema.is(
  Schema.Struct({
    cause: Schema.Struct({ constraint: Schema.Literal("member_organization_user_unique") }),
  }),
);

const decodeMembership = Schema.decodeUnknownSync(
  Schema.Struct({ organizationId: Schema.String, userId: Schema.String }),
);

export function authDatabaseAdapter(database: DB) {
  const adapterOf = drizzleAdapter(database, { provider: "pg", schema });

  return (options: BetterAuthOptions) => {
    const adapter = adapterOf(options);
    const create = adapter.create;

    const createOrKeepMember: typeof create = async <T extends Record<string, unknown>, R = T>(
      input: Parameters<typeof create<T, R>>[0],
    ) => {
      try {
        return await create<T, R>(input);
      } catch (failure) {
        if (input.model !== MEMBER_MODEL || !isMembershipConflict(failure)) throw failure;

        const { organizationId, userId } = decodeMembership(input.data);

        const standing = await adapter.findOne<R>({
          model: MEMBER_MODEL,
          where: [
            { field: "organizationId", value: organizationId },
            { field: "userId", value: userId },
          ],
        });

        if (standing === null) throw failure;

        return standing;
      }
    };

    return Object.assign(adapter, { create: createOrKeepMember });
  };
}

class LazyPool {
  query(...args: Parameters<Pool["query"]>): ReturnType<Pool["query"]> {
    return getPool().query(...args);
  }

  connect(): Promise<PoolClient> {
    return getPool().connect();
  }
}

// SAFETY: Drizzle's node-postgres session reaches a pool only through `query`, `connect`, and the
// constructor name check above; `LazyPool` answers all three, and every other `pg.Pool` member the
// type names is never called on it.
const lazyPool = new LazyPool() as NodePgClient;

export const authDatabase = drizzle({ client: lazyPool });
