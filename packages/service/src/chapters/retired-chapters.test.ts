import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { fakeWorkspaceSeams, getTestDB } from "@repo/database/testing";
import { LIVE_POLL, LIVE_READ_HOLD, LIVE_USER_QUERY } from "@repo/features/live-wire";
import { PULL_REQUEST_CHAPTERS_READ } from "@repo/features/pull-request-chapters-live";
import { HTTP_METHOD } from "@repo/wire";
import { Clock, Duration, Effect, Fiber, Layer, Schema } from "effect";
import { TestClock } from "effect/testing";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { liveProcedures } from "../live/live-procedures.js";
import { answerNoChapters } from "../live/retired-chapters-read.js";
import { HOSTED_API_FLOOR } from "../orpc/handler.js";
import { sessionOfBearer } from "../testing/bearer-session.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import { pullRequestChaptersProcedures } from "./pull-request-chapters-procedures.js";

const CHAPTERS_RETIRED_IN_API = 40;

const USER = "user-dana";

const REPOSITORY = `workspaceId=${randomUUID()}&repository=acme/relay&number=42`;

const AGENT_ID = randomUUID();

const NO_CHAPTERS_YET = {
  pullRequest: { number: 42, generatable: false, chapters: { status: "none" } },
};

const askedWithoutDatabase = (method: string, path: string, bearer: string | undefined = USER) =>
  Effect.gen(function* () {
    const response = yield* hostedAnswer(
      {
        pullRequestChapters: pullRequestChaptersProcedures({ resolveUserId: sessionOfBearer }),
        live: liveProcedures({
          resolveUserId: sessionOfBearer,
          workspaces: yield* fakeWorkspaceSeams,
        }),
      },
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      new Request(new URL(path, "https://app.test"), {
        method,
        headers: bearer === "" ? {} : { authorization: `Bearer ${bearer}` },
      }),
    );

    return {
      status: response.status,
      body: JSON.parse(yield* Effect.promise(() => response.text())),
    };
  });

it("the retired chapters operations and live reads are to be deleted once the API floor reaches the version that dropped them", () => {
  expect(HOSTED_API_FLOOR).toBeLessThan(CHAPTERS_RETIRED_IN_API);
});

it.layer(getTestDB())("the retired chapters routes", (it) => {
  it.effect.each([
    [HTTP_METHOD.GET, `/api/pull-requests/chapters?${REPOSITORY}`],
    [HTTP_METHOD.POST, `/api/pull-requests/chapters?${REPOSITORY}`],
    [HTTP_METHOD.GET, `/api/agents/${AGENT_ID}/chapters?number=42`],
    [HTTP_METHOD.POST, `/api/agents/${AGENT_ID}/chapters?number=42`],
  ] as const)("%s %s answers no chapters without the database", ([method, path]) =>
    Effect.gen(function* () {
      assert.deepEqual(yield* askedWithoutDatabase(method, path), {
        status: HOSTED_HTTP_STATUS.OK,
        body: NO_CHAPTERS_YET,
      });
      assert.equal(
        (yield* askedWithoutDatabase(method, path, "")).status,
        HOSTED_HTTP_STATUS.UNAUTHORIZED,
      );
    }),
  );

  it.effect.each([
    `/api/live/pull-request-chapters?id=${AGENT_ID}&number=42`,
    `/api/live/repository-pull-request-chapters?${REPOSITORY}`,
  ])("%s answers no rows without the database", (path) =>
    Effect.gen(function* () {
      const { status, body } = yield* askedWithoutDatabase(
        HTTP_METHOD.GET,
        `${path}&${LIVE_USER_QUERY}=${USER}`,
      );

      assert.equal(status, HOSTED_HTTP_STATUS.OK);
      const answer = Schema.decodeUnknownSync(PULL_REQUEST_CHAPTERS_READ.answer)(body);
      assert.deepEqual([answer.queries.chapters.rows, answer.generatable], [[], false]);
      assert.equal(
        (yield* askedWithoutDatabase(HTTP_METHOD.GET, `${path}&${LIVE_USER_QUERY}=user-other`))
          .status,
        HOSTED_HTTP_STATUS.UNAUTHORIZED,
      );
    }),
  );
});

it.effect("a client already told of no chapters is held before it is told again", () =>
  Effect.gen(function* () {
    const poll = (after?: string) =>
      Effect.gen(() =>
        answerNoChapters({
          input: {
            id: randomUUID(),
            number: "42",
            [LIVE_USER_QUERY]: USER,
            ...(after === undefined ? undefined : { [LIVE_POLL.AFTER]: after }),
          },
          context: { userId: USER },
        }),
      );

    const { digest } = (yield* poll()).queries.chapters;
    const held = yield* Effect.forkChild(poll(digest));

    yield* TestClock.adjust(Duration.subtract(LIVE_READ_HOLD, Duration.seconds(1)));
    expect(held.pollUnsafe()).toBeUndefined();
    yield* TestClock.adjust(Duration.seconds(1));
    expect((yield* Fiber.join(held)).queries.chapters.rows).toEqual([]);
  }),
);
