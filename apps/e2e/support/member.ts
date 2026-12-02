import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { sqlClientOverUrl } from "@repo/database/core/sql-client";
import { PROVIDER_KEY_KIND } from "@repo/features/provider-key-wire";
import { demoDatabaseUrl } from "@repo/service/demo/demo-database";
import { type DemoMemberSeeded, seedDemoMember } from "@repo/service/demo/demo-member";
import { demoAuth } from "@repo/service/demo/demo-seed";
import { drizzle } from "drizzle-orm/node-postgres";
import { Effect, Redacted, Result } from "effect";
import { Pool } from "pg";
import { DATABASE_URL_PATH, RUN_SECRETS } from "./run-secrets.js";
import { test as base } from "./test.js";

interface MemberAsk {
  readonly taskName?: string;
  readonly credential?: boolean;
  readonly setupFinished?: boolean;
}

function placeholderCredential() {
  return {
    kind: PROVIDER_KEY_KIND.API_KEY,
    key: Redacted.make(`journey-placeholder-${randomBytes(16).toString("hex")}`),
    ring: Redacted.make(RUN_SECRETS.PROVIDER_KEY_ENCRYPTION_KEYS),
  };
}

export function suiteDatabaseUrl(): string {
  const url = demoDatabaseUrl(readFileSync(DATABASE_URL_PATH, "utf8").trim());

  if (Result.isFailure(url)) throw new Error(`The suite's database is refused (${url.failure})`);

  return url.success;
}

function seedMember(ask: MemberAsk): Promise<DemoMemberSeeded> {
  const url = suiteDatabaseUrl();

  const seeded = Effect.gen(function* () {
    const pool = yield* Effect.acquireRelease(
      Effect.sync(() => new Pool({ connectionString: url })),
      (opened) => Effect.promise(() => opened.end()),
    );

    const auth = demoAuth(drizzle({ client: pool }), () => randomUUID());

    return yield* seedDemoMember(auth, {
      ...(ask.taskName === undefined ? undefined : { taskName: ask.taskName }),
      ...(ask.credential === true ? { credential: placeholderCredential() } : undefined),
      ...(ask.setupFinished === undefined ? undefined : { setupFinished: ask.setupFinished }),
    }).pipe(Effect.provide(sqlClientOverUrl(url)));
  });

  return Effect.runPromise(Effect.scoped(seeded));
}

export const test = base.extend<{ memberAsk: MemberAsk; member: DemoMemberSeeded }>({
  memberAsk: [{}, { option: true }],
  member: async ({ memberAsk }, use) => {
    await use(await seedMember(memberAsk));
  },
});

export { expect } from "./test.js";
