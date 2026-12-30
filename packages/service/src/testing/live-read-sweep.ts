import { expect, it } from "@effect/vitest";
import { LIVE_PARAM } from "@repo/features/live-read";
import { Effect, Option } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { BoundLiveRead } from "../live/live-read-binding.js";
import { syncMovedOf } from "../sync/live-query.js";
import {
  type Asked,
  argumentsOf,
  ask,
  LIVE_READS,
  pollsOf,
  TENANTS_SEEDED,
  Tenants,
} from "./live-isolation.js";
import { runLive } from "./live-statement.js";

const SWEEP_PARTS = 2;

const ANSWERED: ReadonlySet<number> = new Set([
  HOSTED_HTTP_STATUS.OK,
  HOSTED_HTTP_STATUS.BAD_REQUEST,
  HOSTED_HTTP_STATUS.FORBIDDEN,
  HOSTED_HTTP_STATUS.NOT_FOUND,
]);

function withoutZeroCounts(text: string, { personId }: Asked): string {
  if (personId === undefined) return text;
  const row = JSON.stringify({ personId, assigned: 0, created: 0, agents: 0 });

  return text.replaceAll(JSON.stringify(row).slice(1, -1), "");
}

function paramsOf({ declaration }: BoundLiveRead, userId: string, asked: Asked) {
  return Object.fromEntries(
    Object.entries(declaration.params).map(([name, param]) => [
      name,
      param === LIVE_PARAM.USER ? userId : (asked[name] ?? ""),
    ]),
  );
}

export function sweepLiveReads(part: 0 | 1): void {
  it.layer(TENANTS_SEEDED)("a live read asked by a member of tenant one", (it) => {
    const swept = LIVE_READS.filter((_, index) => index % SWEEP_PARTS === part);

    for (const read of swept) {
      const { delta } = read;

      if (delta === undefined) continue;

      it.effect(`${read.name} has no row to answer where nothing moved`, () =>
        Effect.gen(function* () {
          const { one, two } = yield* Tenants;

          for (const tenant of [one, two]) {
            for (const asked of argumentsOf(read, [tenant])) {
              const params = paramsOf(read, tenant.userId, asked);
              const statements = Option.getOrThrow(delta.statements(params, syncMovedOf([])));
              const rows = yield* Effect.forEach(Object.values(statements), runLive);

              expect(rows.flat(), JSON.stringify(asked)).toEqual([]);
            }
          }
        }),
      );
    }

    for (const read of swept) {
      it.effect(
        `${read.name} answers no secret and no row of tenant two, and tenant two its own`,
        () =>
          Effect.gen(function* () {
            const { one, two, settledBeforeTwo, wordsOfTwo, secrets } = yield* Tenants;
            const polls = pollsOf(read, settledBeforeTwo);
            const leaks: unknown[] = [];

            for (const asked of argumentsOf(read, [one, two])) {
              for (const poll of polls) {
                const { status, text } = yield* ask(read, one.userId, { ...asked, ...poll });
                const said = withoutZeroCounts(text, asked);
                const words = [...wordsOfTwo, ...secrets].filter((word) => said.includes(word));

                if (words.length > 0 || !ANSWERED.has(status))
                  leaks.push({ asked, poll, status, words });
              }
            }

            expect(leaks).toEqual([]);
            const unheld: Asked[] = [];
            const shown: string[] = [];

            for (const poll of polls) {
              let held = false;

              for (const asked of argumentsOf(read, [two])) {
                const { text } = yield* ask(read, two.userId, { ...asked, ...poll });
                const said = withoutZeroCounts(text, asked);
                held ||= wordsOfTwo.some((word) => said.includes(word));
                shown.push(...secrets.filter((secret) => text.includes(secret)));
              }

              if (!held) unheld.push(poll);
            }

            expect(shown).toEqual([]);
            expect(unheld, `the seed gives tenant two no row of ${read.name}`).toEqual([]);
          }),
      );
    }
  });
}
