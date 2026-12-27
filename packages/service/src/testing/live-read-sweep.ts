import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  type Asked,
  argumentsOf,
  ask,
  LIVE_READS,
  pollsOf,
  TENANTS_SEEDED,
  Tenants,
} from "./live-isolation.js";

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

export function sweepLiveReads(part: 0 | 1): void {
  it.layer(TENANTS_SEEDED)("a live read asked by a member of tenant one", (it) => {
    for (const read of LIVE_READS.filter((_, index) => index % SWEEP_PARTS === part)) {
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
