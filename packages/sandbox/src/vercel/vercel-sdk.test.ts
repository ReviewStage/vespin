/**
 * vercel-sdk.test.ts -- `Sandbox` as Vercel answers it, against a scripted fake of Vercel behind the SDK's `fetch`: what a failure says (the call, Vercel's status and error or the cause's, every token-shaped run redacted) and which of the package's failures Vercel's answer is; and what the adapter decides beside the SDK: a get-or-create hands a sandbox it created to its setup, resizes a stopped one alone, and meets its name taken with the sandbox holding it, a create refuses it as taken, a sandbox or a snapshot already gone reads as gone, a delete wakes nothing, a touch lengthens a running session alone, by the rule `TOUCH` sets, and the project's sessions are read back only as far as asked.
 */

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Duration, Effect, Fiber, Layer, Predicate } from "effect";
import { FetchHttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import { EndedSessionsOnDelete, Sandbox } from "../sandbox.js";
import { SANDBOX_CALL, type SandboxError } from "../vocabulary.js";
import {
  driveAnswered,
  fixtureToken,
  sandboxDeleted,
  sandboxFetchOver,
  sandboxFound,
  sessionAnswered,
} from "./testing/vercel-sandbox-fake.js";
import { SandboxToken, vercelSandboxLayer } from "./vercel-sdk.js";

const SESSION = "sbs_fixture";
const NAME = "luke-native-fixture";
const REFUSAL = { code: "bad_request", message: "Invalid request: the fixture's refusal" } as const;
const SECRET_ENV = "fixture-secret-env-value";
const CREATED_AT = Date.UTC(2026, 10, 5);

/** A sandbox as Vercel's list names it, up in the session it runs. */
const RUNNING_SANDBOX = {
  name: NAME,
  status: "running",
  currentSessionId: SESSION,
  createdAt: CREATED_AT,
} as const;

/** A create of the fixture's sandbox, with a secret in its environment. */
const CREATE_ASK = {
  name: NAME,
  from: { image: "agent-image:fixture" },
  tags: {},
  vcpus: 2,
  env: { SECRET: SECRET_ENV },
} as const;

type Responder = (url: string, init: RequestInit) => Response | Promise<Response>;

/** `Sandbox` under the fixture's token, or the reader given, the SDK sending through the responder given. */
function apiOver(respond: Responder, readToken?: () => Promise<string>) {
  const under = Layer.mergeAll(
    FetchHttpClient.layer,
    sandboxFetchOver(respond),
    ...(readToken === undefined ? [] : [Layer.succeed(SandboxToken, readToken)]),
  );

  return Effect.provide(Effect.service(Sandbox), Layer.provide(vercelSandboxLayer, under));
}

/** The failure's line, where it is one that carries one. */
function detailOf(failure: SandboxError): string | undefined {
  return Predicate.isTagged(failure, "SandboxUnavailable") ? failure.detail : undefined;
}

const refusedWith = (status: number) => () => Response.json({ error: REFUSAL }, { status });

it.effect("a secret Vercel or a cause echoes back is redacted from the detail", () =>
  Effect.gen(function* () {
    const echoed = `env SECRET=${SECRET_ENV} under Bearer ${fixtureToken()}`;

    const refusing = yield* apiOver(() =>
      Response.json({ error: { code: "bad_request", message: echoed } }, { status: 400 }),
    );

    // Note that the cause is an abort, because the SDK tries any other failure to connect again on a real timer.
    const throwing = yield* apiOver(() => {
      throw Object.assign(new Error(echoed), { name: "AbortError" });
    });

    for (const api of [refusing, throwing]) {
      const failure = yield* Effect.flip(api.create(CREATE_ASK));
      assert.match(detailOf(failure) ?? "", /env SECRET=\[redacted\] under Bearer \[redacted\]/u);
      assert.equal(failure.message.includes(SECRET_ENV), false);
      assert.equal(failure.message.includes(fixtureToken()), false);
    }
  }),
);

it.effect(
  "a get-or-create resumes the sandbox standing, hands one it created to onCreate before it answers, and meets its name taken on its create with the sandbox holding it, handed to onCreate too, but never a drive still attached; a create refuses that name as taken",
  () =>
    Effect.gen(function* () {
      const gets: (string | null)[] = [];
      let standing = true;
      let taken: string | undefined;

      const api = yield* apiOver((url, init) => {
        if (init.method === "POST") {
          if (taken !== undefined) {
            standing = true;

            return Response.json(
              { error: { code: taken, message: "the name is taken" } },
              { status: 409 },
            );
          }

          return Response.json(sandboxFound(RUNNING_SANDBOX));
        }

        gets.push(new URL(url).searchParams.get("resume"));

        return standing ? Response.json(sandboxFound(RUNNING_SANDBOX)) : refusedWith(404)();
      });

      const setUp: string[] = [];

      const onCreate = async (created: { readonly running: string }) => {
        setUp.push(created.running);
      };

      const found = yield* api.getOrCreate(CREATE_ASK, onCreate);
      const setUpOnFound = setUp.length;
      standing = false;
      const created = yield* api.getOrCreate(CREATE_ASK, onCreate);
      taken = "sandbox_already_exists";
      const joined = yield* api.getOrCreate(CREATE_ASK, onCreate);
      const refused = yield* Effect.flip(api.create(CREATE_ASK));

      assert.deepEqual(
        [found, created, joined].map((each) => each.running),
        [SESSION, SESSION, SESSION],
      );
      assert.equal(setUpOnFound, 0);
      assert.deepEqual(setUp, [SESSION, SESSION]);
      // Each open first looks for a stopped sandbox to resize, which resumes nothing.
      assert.deepEqual(gets, ["false", "true", "false", "true", "false", "true", "true"]);
      assert.equal(refused._tag, "SandboxNameTaken");
      assert.equal(refused.call, SANDBOX_CALL.CREATE);

      // A drive still attached is the create's refusal, joined to no sandbox and set up nowhere.
      standing = false;
      taken = "drive_attached";
      const attached = yield* Effect.flip(api.getOrCreate(CREATE_ASK, onCreate));
      assert.equal(attached._tag, "SandboxUnavailable");
      assert.equal(setUp.length, 2);
    }),
);

/** Whether a call was one on a drive. */
const onDrive = (url: URL) => url.pathname.includes("/drives/");

/** Whether a call was a list of sessions. */
const onSessions = (url: URL) => url.pathname.endsWith("/v2/sandboxes/sessions");

/** A page of one session of the fixture's sandbox, as the list answers it, in the status given. */
const sessionListed = (status: string) =>
  Response.json({
    sessions: [
      {
        ...sandboxFound(RUNNING_SANDBOX).session,
        status,
        sourceSandboxName: NAME,
        ...(status === "stopped"
          ? { duration: 60_000, activeCpuDurationMs: 9_000, stoppedAt: CREATED_AT + 60_000 }
          : undefined),
      },
    ],
    pagination: { count: 1, next: null },
  });

it.effect(
  "a delete stops a running session, waits until it stopped, hands its ended sessions on, then deletes the drive the sandbox owns, then the sandbox",
  () =>
    Effect.gen(function* () {
      const writes: string[] = [];
      const handed: string[] = [];
      let status = "running";

      const api = yield* apiOver((url, init) => {
        const method = init.method ?? "GET";
        const { pathname } = new URL(url);

        // The path as Vercel's REST reference spells it, past the SDK's own prefix.
        if (method !== "GET") writes.push(`${method} ${pathname.replace(/^\/api/u, "")}`);

        if (onDrive(new URL(url))) {
          return Response.json(driveAnswered({ id: "drv_own", name: `${NAME}-drive` }));
        }

        if (pathname.endsWith("/stop")) {
          status = "stopping";

          return Response.json(sessionAnswered({ id: SESSION, status }));
        }

        if (onSessions(new URL(url))) {
          // The session is still stopping at the first read, and stopped by the next.
          const listed = sessionListed(status);
          status = "stopped";

          return listed;
        }

        return Response.json(
          method === "DELETE"
            ? sandboxDeleted(RUNNING_SANDBOX)
            : sandboxFound({ ...RUNNING_SANDBOX, status }),
        );
      });

      const deleted = yield* Effect.forkChild(
        api.delete(NAME).pipe(
          Effect.provideService(EndedSessionsOnDelete, (sessions) =>
            // Each session is named with how many writes came before it, so it is seen handed on before either delete.
            Effect.sync(() =>
              handed.push(...sessions.map((each) => `${each.id} after ${writes.length}`)),
            ),
          ),
        ),
      );

      yield* TestClock.adjust(Duration.seconds(1));
      yield* Fiber.join(deleted);

      assert.deepEqual(handed, [`${SESSION} after 1`]);
      assert.deepEqual(writes, [
        `POST /v2/sandboxes/sessions/${SESSION}/stop`,
        `DELETE /v2/sandboxes/drives/${NAME}-drive`,
        `DELETE /v2/sandboxes/${NAME}`,
      ]);
    }),
);

it.effect(
  "a minted PTY address off Vercel's sandbox domain is refused, its token never handed on",
  () =>
    Effect.gen(function* () {
      const addresses = [
        "wss://pty.attacker.test/ws",
        "wss://vercel.run.attacker.test/ws",
        "ws://sbx-fixture.vercel.run/ws",
        "wss://user:pass@sbx-fixture.vercel.run/ws",
      ];

      for (const address of addresses) {
        const api = yield* apiOver((url) =>
          new URL(url).pathname.endsWith("/interactive")
            ? Response.json({ url: address, token: "pty-token" })
            : Response.json(sandboxFound(RUNNING_SANDBOX)),
        );

        const refused = yield* Effect.flip(api.openInteractive(NAME));
        assert.equal(refused._tag, "SandboxUnavailable", address);
      }

      const minted = yield* apiOver((url) =>
        new URL(url).pathname.endsWith("/interactive")
          ? Response.json({ url: "wss://sbx-fixture.vercel.run/ws", token: "pty-token" })
          : Response.json(sandboxFound(RUNNING_SANDBOX)),
      );

      assert.equal((yield* minted.openInteractive(NAME)).url, "wss://sbx-fixture.vercel.run/ws");
    }),
);

it.effect(
  "a touch makes a running session end five minutes from now, only where that moves it more than 30 seconds, never past 24 hours from its start, and touches nothing not running",
  () =>
    Effect.gen(function* () {
      const minutes = (count: number) => Duration.toMillis(Duration.minutes(count));
      let status = "running";
      let timeout = minutes(5);
      const extensions: number[] = [];

      const api = yield* apiOver((url, init) => {
        if (status === "gone") return refusedWith(404)();

        if (!new URL(url).pathname.endsWith("/extend-timeout")) {
          return Response.json(sandboxFound({ ...RUNNING_SANDBOX, status, timeout }));
        }

        const { duration }: { readonly duration: number } = JSON.parse(String(init.body));
        extensions.push(duration);
        timeout += duration;

        return Response.json(
          sessionAnswered({ id: SESSION, status, createdAt: CREATED_AT, timeout }),
        );
      });

      const touchedAt = (since: number) =>
        Effect.andThen(TestClock.setTime(CREATED_AT + since), api.touch(NAME));

      // Ends at 5:00; touched at 0:20 it would end at 5:20, too little to extend.
      yield* touchedAt(Duration.toMillis(Duration.seconds(20)));
      // Touched at 2:00, it ends at 7:00.
      yield* touchedAt(minutes(2));
      // Touched a minute short of 24 hours, it ends at 24 hours, and touched again, stays there.
      yield* touchedAt(minutes(24 * 60 - 1));
      yield* touchedAt(minutes(24 * 60 - 1) + 1);
      status = "stopped";
      yield* touchedAt(minutes(24 * 60 + 10));
      status = "gone";
      yield* touchedAt(minutes(24 * 60 + 20));

      assert.deepEqual(extensions, [minutes(2), minutes(24 * 60 - 7)]);
    }),
);
