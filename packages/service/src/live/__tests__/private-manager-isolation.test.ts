import { expect, it } from "@effect/vitest";
import { PRIVATE_MANAGER_WORD, type TestTenant } from "@repo/database/testing";
import { Effect } from "effect";
import {
  type Asked,
  argumentsOf,
  ask,
  LIVE_READS,
  pollsOf,
  TENANTS_SEEDED,
  Tenants,
} from "../../testing/live-isolation.js";

const PRIVATE_MANAGER_READS: ReadonlySet<string> = new Set([
  "agentSuggestion",
  "agentTranscript",
  "managerChat",
  "managerChatPinRows",
  "managerChatPins",
  "managerChatThread",
  "managerThreadRows",
  "managerThreads",
  "messageQuotes",
  "messages",
]);

const asPrivateManager = (tenant: TestTenant): TestTenant => ({
  ...tenant,
  managerId: tenant.privateManagerId,
  chatId: tenant.privateChatId,
});

function namesPrivateManager({ id }: Asked, { privateManagerId }: TestTenant): boolean {
  return id === undefined || id === privateManagerId;
}

it.layer(TENANTS_SEEDED)("a private Manager's words", (it) => {
  for (const read of LIVE_READS) {
    it.effect(`${read.name} answers them to its member alone`, () =>
      Effect.gen(function* () {
        const { one, two, settledBeforeTwo } = yield* Tenants;

        const cases = argumentsOf(read, [asPrivateManager(two)]).filter((asked) =>
          namesPrivateManager(asked, two),
        );

        const leaks: unknown[] = [];
        const unheld: Asked[] = [];

        for (const poll of pollsOf(read, settledBeforeTwo)) {
          let held = false;

          for (const asked of cases) {
            for (const outsider of [two.teammateId, one.userId]) {
              const { text } = yield* ask(read, outsider, { ...asked, ...poll });
              const leaked = text.includes(PRIVATE_MANAGER_WORD) && text.includes(two.mark);

              if (leaked) leaks.push({ asked, poll, outsider });
            }

            if (!PRIVATE_MANAGER_READS.has(read.name) || held) continue;
            const own = yield* ask(read, two.userId, { ...asked, ...poll });
            held = own.text.includes(PRIVATE_MANAGER_WORD);
          }

          if (!held) unheld.push(poll);
        }

        expect(leaks).toEqual([]);

        if (PRIVATE_MANAGER_READS.has(read.name)) expect(unheld).toEqual([]);
      }),
    );
  }
});
