import { assert, expect, it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import { teammateDevicesSeenSince } from "@repo/database/models/device-store";
import { fakeWorkspaceSeams, getTestDB } from "@repo/database/testing";
import { MEDIA_COMMENTS_READ, TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import { HOSTS_READ } from "@repo/features/host-live";
import { LIVE_POLL } from "@repo/features/live-wire";
import { MACHINE_ASKS_READ } from "@repo/features/machine-ask-live";
import { MACHINE_COMMANDS_READ } from "@repo/features/machine-command-live";
import { MACHINES_READ } from "@repo/features/machine-live";
import { WORKSPACE_ENVIRONMENT_READ } from "@repo/features/workspace-environment-live";
import { Effect } from "effect";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  type Asked,
  argumentsOf,
  ask,
  configValueOf,
  LIVE_READS,
  pollsOf,
  secretValueOf,
  TENANTS_SEEDED,
  Tenants,
} from "../../testing/live-isolation.js";
import { liveProcedures } from "../live-procedures.js";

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

it.effect("covers every live read the service registers", () =>
  Effect.gen(function* () {
    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeedNone,
      workspaces: yield* fakeWorkspaceSeams,
    });

    expect(LIVE_READS.map((read) => read.name).toSorted()).toEqual(
      Object.keys(procedures).toSorted(),
    );
  }).pipe(Effect.provide(getTestDB())),
);

it.layer(TENANTS_SEEDED)("a live read asked by a member of tenant one", (it) => {
  for (const read of LIVE_READS) {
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

  it.effect("shows a member the workspace's plain config beside its secret's name alone", () =>
    Effect.gen(function* () {
      const { two } = yield* Tenants;
      const read = LIVE_READS.find(({ name }) => name === WORKSPACE_ENVIRONMENT_READ.name);

      if (read === undefined) return yield* Effect.die("the environment read is not registered");

      const { text } = yield* ask(read, two.userId, {
        workspaceId: two.workspaceId,
      });

      expect(text).toContain(configValueOf(two));
      expect(text).toContain("SAVED_SECRET");
      expect(text).not.toContain(secretValueOf(two));
    }),
  );

  it.effect(
    "a comment on a task's file is read by whoever opens the task, and by no other member of its workspace",
    () =>
      Effect.gen(function* () {
        const { two } = yield* Tenants;
        const comment = `${two.mark} closed comment`;

        for (const [name, asked] of [
          [MEDIA_COMMENTS_READ.name, { id: two.closedFileId }],
          [TASK_COMMENTS_READ.name, { id: two.closedTaskId, media: two.closedFileId }],
        ] as const) {
          const read = LIVE_READS.find((each) => each.name === name) ?? assert.fail(name);

          for (const poll of [{}, { [LIVE_POLL.SYNC]: "" }]) {
            const opened = yield* ask(read, two.userId, { ...asked, ...poll });
            const shut = yield* ask(read, two.teammateId, { ...asked, ...poll });

            expect(opened.text).toContain(comment);
            expect(shut.status).toBe(HOSTED_HTTP_STATUS.NOT_FOUND);
            expect(shut.text).not.toContain(two.mark);
          }
        }
      }),
  );

  it.effect(
    "a device a teammate may run agents on is shown to them alone, and its live rows to its owner alone",
    () =>
      Effect.gen(function* () {
        const { one, two, settledBeforeTwo } = yield* Tenants;

        const lent = (readerId: string) =>
          Effect.map(
            Effect.flatMap(memberDb(readerId), (db) => teammateDevicesSeenSince(db, new Date(0))),
            (devices) => devices.map(({ id }) => id),
          );

        expect(yield* lent(two.teammateId)).toEqual([two.deviceId]);
        expect(yield* lent(one.userId)).toEqual([]);

        const deviceReads = [HOSTS_READ, MACHINES_READ, MACHINE_ASKS_READ, MACHINE_COMMANDS_READ];
        const names = new Set<string>(deviceReads.map(({ name }) => name));
        const reads = LIVE_READS.filter(({ name }) => names.has(name));

        expect(reads).toHaveLength(names.size);

        for (const read of reads) {
          for (const poll of pollsOf(read, settledBeforeTwo)) {
            const said = (userId: string) =>
              Effect.map(
                Effect.forEach(argumentsOf(read, [two]), (asked) =>
                  ask(read, userId, { ...asked, ...poll }),
                ),
                (answers) => answers.some(({ text }) => text.includes(two.mark)),
              );

            expect([read.name, poll, yield* said(two.userId)]).toEqual([read.name, poll, true]);
            expect([read.name, poll, yield* said(two.teammateId)]).toEqual([
              read.name,
              poll,
              false,
            ]);
          }
        }
      }),
  );
});
