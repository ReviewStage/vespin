import { expect, it } from "@effect/vitest";
import { AGENT_SUGGESTION_READ } from "@repo/features/agent-suggestion-live";
import { LIVE_POLL_URL } from "@repo/features/live-wire";
import { WORKSPACE_MEMBERS_READ } from "@repo/features/workspace-live";
import { Effect, Fiber, Schema } from "effect";
import { TestClock } from "effect/testing";
import { Reporter } from "./effect/seams.js";
import { firstReadOf, followTakingRows, restarting } from "./live-follow.js";
import { pushLive } from "./live-push.js";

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
