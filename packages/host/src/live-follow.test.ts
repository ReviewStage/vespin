import { expect, it } from "@effect/vitest";
import { AGENT_SUGGESTION_READ } from "@repo/features/agent-suggestion-live";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { liveRowsInSlices } from "@repo/features/live-read";
import { LIVE_POLL_URL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import { WORKSPACE_MEMBERS_READ } from "@repo/features/workspace-live";
import { ForegroundClock, foregroundClockOver } from "@repo/runtime/effect";
import { SyncTelemetry } from "@repo/sync";
import { Clock, Effect, Fiber, Schema } from "effect";
import { TestClock } from "effect/testing";
import { CatchupFallbacks } from "./catchup-fallbacks.js";
import { Reporter } from "./effect/seams.js";
import {
  firstRead,
  firstReadOf,
  followTakingRows,
  type LiveFailure,
  restarting,
  type SealedRead,
} from "./live-follow.js";
import { accountSeal, pushLive } from "./live-push.js";
import { recordingTelemetry } from "./testing/recording-telemetry.js";

type Members = typeof WORKSPACE_MEMBERS_READ.rows.Type;

const part = {
  capability: LIVE_POLL_URL,
  queryFingerprint: "fingerprint",
  expiresAt: 0,
  rows: [],
};

function decodedOnThird<Queries>(undecodable: Queries, decodable: Queries) {
  const answers = [undecodable, undecodable];

  return Effect.sync(() => ({ url: LIVE_POLL_URL, queries: answers.pop() ?? decodable }));
}

it.effect(
  "a read that does not decode is reported once by its name, however often it is retried",
  () =>
    Effect.gen(function* () {
      const reports: string[] = [];
      const landed: string[] = [];

      const members = decodedOnThird<Record<string, typeof part>>(
        { members: part },
        { members: part, former: part },
      );

      const followed = restarting(
        Effect.flatMap(members, (answer) =>
          followTakingRows(
            { poll: () => Effect.never },
            firstReadOf(answer),
            WORKSPACE_MEMBERS_READ.rows,
            () => Effect.sync(() => landed.push("members")),
          ).pipe(Effect.ignore, Effect.as(true)),
        ),
      );

      const suggestions = decodedOnThird<Record<string, typeof part>>(
        { unread: part },
        { suggestion: part },
      );

      const pushed = pushLive({
        seal: (poll) => (poll ? Effect.never : suggestions),
        rows: AGENT_SUGGESTION_READ.rows,
        decode: (rows) => Schema.decodeUnknownOption(AGENT_SUGGESTION_READ.rows)(rows),
        publish: () => Effect.sync(() => landed.push("suggestion")),
      });

      const following = yield* Effect.all([followed, pushed], { concurrency: "unbounded" }).pipe(
        Effect.provideService(Reporter, { report: (message) => reports.push(message) }),
        Effect.forkChild,
      );

      yield* Effect.repeat(TestClock.adjust("1 minute"), { times: 4 });
      yield* Fiber.interrupt(following);

      expect(landed.toSorted()).toEqual(["members", "suggestion"]);
      expect(reports.toSorted()).toEqual([
        "The live read agentSuggestion did not decode: SchemaError: Composite at suggestion (MissingKey)",
        "The live read workspaceMembers did not decode: SchemaError: Composite at former (MissingKey)",
      ]);
    }),
);

it.effect("a row that does not decode is dropped and reported by its read, part, and count", () =>
  Effect.gen(function* () {
    const reports: string[] = [];
    const landed: string[][] = [];

    const member = {
      id: "1",
      userId: "ada",
      name: "Ada",
      email: "ada@example.com",
      role: "member",
      image: null,
    };

    const answer = {
      url: LIVE_POLL_URL,
      queries: {
        members: { ...part, rows: [member, { ...member, id: 2, name: "Secret name" }] },
        former: part,
      },
    };

    const suggestion = { threadRoot: "root", text: "Ship it" };

    const suggestions = {
      url: LIVE_POLL_URL,
      queries: {
        suggestion: { ...part, rows: [suggestion, { threadRoot: 2, text: "Secret text" }] },
      },
    };

    const following = (
      rows: Parameters<typeof followTakingRows<"members" | "former", Members>>[2],
    ) =>
      followTakingRows({ poll: () => Effect.never }, firstReadOf(answer), rows, ({ members }) =>
        Effect.sync(() => landed.push(members.map(({ name }) => name))),
      );

    const pushed = pushLive({
      seal: (poll) => (poll ? Effect.never : Effect.succeed(suggestions)),
      rows: AGENT_SUGGESTION_READ.rows,
      decode: (rows) => Schema.decodeUnknownOption(AGENT_SUGGESTION_READ.rows)(rows),
      publish: (rows) =>
        Effect.sync(() => landed.push(rows?.suggestion.map(({ text }) => text) ?? [])),
    });

    const sliced: string[] = [];

    const reporting = Effect.provideService(Reporter, {
      report: (message) => reports.push(message),
    });

    const running = yield* Effect.all(
      [
        following(WORKSPACE_MEMBERS_READ.rows).pipe(reporting),
        following(WORKSPACE_MEMBERS_READ.rows).pipe(reporting),
        following(liveRowsInSlices(WORKSPACE_MEMBERS_READ)).pipe(
          Effect.provideService(Reporter, { report: (message) => sliced.push(message) }),
        ),
        pushed.pipe(reporting),
      ],
      { concurrency: "unbounded" },
    ).pipe(Effect.forkChild);

    yield* Effect.repeat(TestClock.adjust("1 second"), { times: 4 });
    yield* Fiber.interrupt(running);

    expect(landed.toSorted()).toEqual([["Ada"], ["Ada"], ["Ada"], ["Ship it"]]);
    expect(sliced).toEqual(["The live read workspaceMembers dropped rows: members 1"]);
    expect(reports.toSorted()).toEqual([
      "The live read agentSuggestion dropped rows: suggestion 1",
      "The live read workspaceMembers dropped rows: members 1",
    ]);
  }),
);

it.effect(
  "a pushed follow reads as the account it began under and ends once another signs in",
  () =>
    Effect.gen(function* () {
      let signedIn: string | undefined = "ada";
      const asked: string[] = [];
      let published = 0;

      const following = yield* pushLive({
        seal: accountSeal({ accountId: () => signedIn, gate: () => true }, (userId) =>
          Effect.sync(() => {
            asked.push(userId);

            return { failure: AGENT_CALL_FAILURE.UNANSWERED };
          }),
        ),
        rows: AGENT_SUGGESTION_READ.rows,
        decode: (rows) => Schema.decodeUnknownOption(AGENT_SUGGESTION_READ.rows)(rows),
        publish: () => Effect.sync(() => (published += 1)),
      }).pipe(Effect.forkChild);

      yield* Effect.repeat(TestClock.adjust("1 minute"), { times: 2 });
      const whileAda = asked.length;
      signedIn = "grace";
      yield* Effect.repeat(TestClock.adjust("1 minute"), { times: 2 });
      yield* Fiber.join(following);

      expect(whileAda).toBeGreaterThan(1);
      expect(new Set(asked)).toEqual(new Set(["ada"]));
      expect(published).toBe(asked.length + 1);
    }),
);

type MembersPart = "members" | "former";

const MEMBER = {
  id: "1",
  userId: "ada",
  name: "Ada",
  email: "ada@example.com",
  role: "member",
  image: null,
};

function membersAnswer(
  sync: { readonly past?: string; readonly next: string; readonly page?: string },
  count: number,
): SealedRead<MembersPart> {
  const rows = Array.from({ length: count }, (_none, index) => ({ ...MEMBER, id: `${index}` }));

  return {
    url: LIVE_POLL_URL,
    queries: {
      members: { ...part, rows, sync },
      former: { ...part, sync },
    },
  };
}

const measuredFollow = Effect.fnUntraced(function* (
  opening: Effect.Effect<SealedRead<MembersPart>>,
  poll: (
    sync: string | undefined,
    page: string | undefined,
  ) => Effect.Effect<SealedRead<MembersPart> | LiveFailure>,
) {
  const telemetry = recordingTelemetry();
  const fallbacks: string[] = [];
  const clock = yield* Clock.Clock;
  const foreground = foregroundClockOver(() => clock.currentTimeMillisUnsafe(), true);

  const following = yield* Effect.flatMap(firstRead(opening), (first) =>
    followTakingRows(
      { poll: (_after, _cursor, sync, page) => poll(sync, page) },
      first,
      WORKSPACE_MEMBERS_READ.rows,
      () => Effect.void,
    ),
  ).pipe(
    Effect.provideService(SyncTelemetry, telemetry.sink),
    Effect.provideService(ForegroundClock, foreground),
    Effect.provideService(CatchupFallbacks, (reason) => void fallbacks.push(reason)),
    Effect.forkChild,
  );

  return { following, telemetry, fallbacks };
});

const { rows: _rows, ...UNCHANGED } = part;

const READ = { read: "workspaceMembers" } as const;

it.effect(
  "a follow is measured from its first ask, past its last page, and by how it answered",
  () =>
    Effect.gen(function* () {
      const { following, telemetry } = yield* measuredFollow(
        Effect.delay(Effect.succeed(membersAnswer({ next: "7", page: "p1" }, 2)), "1 second"),
        (_sync, page) =>
          page === undefined
            ? Effect.never
            : Effect.delay(Effect.succeed(membersAnswer({ next: "7" }, 3)), "2 seconds"),
      );

      yield* TestClock.adjust("1 second");
      expect(telemetry.of("sync.read.catch_ups")).toEqual([]);
      yield* TestClock.adjust("2 seconds");
      yield* Fiber.interrupt(following);

      const opened = { ...READ, mode: "snapshot", cause: "opening" };
      expect(telemetry.of("sync.read.catch_ups")).toEqual([{ value: 1, ...opened }]);
      expect(telemetry.of("sync.read.catch_up_rows")).toEqual([{ value: 5, ...opened }]);
      expect(telemetry.of("sync.read.catch_up_duration")).toEqual([{ value: 3_000, ...opened }]);
    }),
);

it.effect(
  "a follow that was offline is measured as it catches up by a delta, and one answered whole as starting over",
  () =>
    Effect.gen(function* () {
      const blocked = { failure: "offline" };
      let online = false;
      let asks = 0;

      const { following, telemetry, fallbacks } = yield* measuredFollow(
        Effect.succeed(membersAnswer({ past: "6", next: "7" }, 1)),
        () =>
          Effect.suspend((): Effect.Effect<SealedRead<MembersPart> | LiveFailure> => {
            if (!online) return Effect.succeed(blocked);
            asks += 1;

            if (asks === 1) return Effect.succeed(membersAnswer({ past: "7", next: "8" }, 2));

            return asks === 2 ? Effect.succeed(membersAnswer({ next: "9" }, 4)) : Effect.never;
          }),
      );

      yield* Effect.repeat(TestClock.adjust("5 seconds"), { times: 11 });
      online = true;
      yield* Effect.repeat(TestClock.adjust("5 seconds"), { times: 3 });
      yield* Fiber.interrupt(following);

      expect(telemetry.of("sync.read.catch_ups")).toEqual([
        { value: 1, ...READ, mode: "delta", cause: "opening" },
        { value: 1, ...READ, mode: "delta", cause: "failure" },
      ]);
      expect(telemetry.of("sync.read.catch_up_rows").map(({ value }) => value)).toEqual([1, 2]);
      expect(telemetry.of("sync.read.started_over")).toEqual([{ value: 1, ...READ }]);
      expect(fallbacks).toEqual(["answered_whole"]);

      const offline = telemetry.of("sync.read.offline_duration");
      expect(offline).toEqual([{ value: expect.any(Number), ...READ }]);
      expect(offline[0]?.value).toBeGreaterThanOrEqual(55_000);
      expect(offline[0]?.value).toBeLessThanOrEqual(65_000);
    }),
);

it.effect("a follow whose sync stalls is counted as it asks whole, and as it catches up", () =>
  Effect.gen(function* () {
    const asked: (string | undefined)[] = [];

    const { following, telemetry, fallbacks } = yield* measuredFollow(
      Effect.succeed(membersAnswer({ next: "7" }, 1)),
      (sync) =>
        Effect.suspend((): Effect.Effect<SealedRead<MembersPart>> => {
          asked.push(sync);

          if (asked.length === 1) {
            return Effect.delay(
              Effect.succeed({
                url: LIVE_POLL_URL,
                queries: { members: UNCHANGED, former: UNCHANGED },
              }),
              "61 seconds",
            );
          }

          return asked.length === 2
            ? Effect.succeed(membersAnswer({ next: "9" }, 2))
            : Effect.never;
        }),
    );

    yield* Effect.repeat(TestClock.adjust("5 seconds"), { times: 13 });
    yield* Fiber.interrupt(following);

    expect(asked).toEqual(["7", undefined, "9"]);
    expect(telemetry.of("sync.read.stall_resets")).toEqual([{ value: 1, ...READ }]);
    expect(telemetry.of("sync.read.started_over")).toEqual([]);
    expect(fallbacks).toEqual(["stalled"]);
    expect(telemetry.of("sync.read.catch_ups")).toEqual([
      { value: 1, ...READ, mode: "snapshot", cause: "opening" },
      { value: 1, ...READ, mode: "snapshot", cause: "stall" },
    ]);
  }),
);

it.effect(
  "a follow cut off between pages is measured as offline, and as it lands its last page",
  () =>
    Effect.gen(function* () {
      let online = false;
      let polls = 0;

      const { following, telemetry } = yield* measuredFollow(
        Effect.succeed(membersAnswer({ past: "6", next: "7" }, 1)),
        (_sync, page) =>
          Effect.suspend((): Effect.Effect<SealedRead<MembersPart> | LiveFailure> => {
            if (page !== undefined) {
              return Effect.succeed(
                online ? membersAnswer({ next: "8" }, 3) : { failure: "offline" },
              );
            }

            polls += 1;

            return polls === 1
              ? Effect.succeed(membersAnswer({ next: "8", page: "p1" }, 2))
              : Effect.never;
          }),
      );

      yield* Effect.repeat(TestClock.adjust("5 seconds"), { times: 11 });
      online = true;
      yield* Effect.repeat(TestClock.adjust("5 seconds"), { times: 2 });
      yield* Fiber.interrupt(following);

      expect(telemetry.of("sync.read.catch_ups")).toEqual([
        { value: 1, ...READ, mode: "delta", cause: "opening" },
        { value: 1, ...READ, mode: "snapshot", cause: "failure" },
      ]);
      const [offline, ...others] = telemetry.of("sync.read.offline_duration");
      expect(others).toEqual([]);
      expect(offline?.value).toBeGreaterThanOrEqual(50_000);
    }),
);

it.effect.each([
  ["moved past its digest", { digest: "d2", rows: [] }, 100],
  ["moved past its cursor", { digest: "d1", rows: [], cursor: { past: "c1", next: "c2" } }, 100],
  ["unmoved", { digest: "d1" }, 500],
  ["with the rows it holds", { digest: "d1", rows: [] }, 500],
  ["a delta with no rows", { rows: [], sync: { past: "1", next: "2" } }, 500],
] as const)("a follow answered %s polls again after its own delay", ([, answer, delay]) =>
  Effect.gen(function* () {
    const askedAt: number[] = [];
    const former = { ...part, digest: "d1" };
    const { rows: _rows, ...unsaid } = part;

    const readOf = (members: SealedLiveQueryWire): SealedRead<"members" | "former"> => ({
      url: LIVE_POLL_URL,
      queries: { members, former },
    });

    const following = yield* followTakingRows(
      {
        poll: () =>
          Effect.flatMap(Clock.currentTimeMillis, (now) =>
            askedAt.push(now) === 1
              ? Effect.succeed(readOf({ ...unsaid, ...answer }))
              : Effect.never,
          ),
      },
      firstReadOf(readOf({ ...part, digest: "d1" })),
      WORKSPACE_MEMBERS_READ.rows,
      () => Effect.void,
    ).pipe(Effect.forkChild);

    yield* Effect.repeat(Effect.yieldNow, { times: 20 });
    yield* TestClock.adjust("1 second");
    yield* Fiber.interrupt(following);
    expect(askedAt).toEqual([0, delay]);
  }),
);
