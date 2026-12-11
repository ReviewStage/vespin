import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Fiber, Layer, Predicate } from "effect";
import { FetchHttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import { Sandbox } from "../sandbox.js";
import { type SandboxError, SNAPSHOTS_KEPT } from "../vocabulary.js";
import {
  commandAnswered,
  commandRunStreamed,
  driveAnswered,
  fixtureToken,
  sandboxDeleted,
  sandboxFetchOver,
  sandboxFound,
  sessionAnswered,
} from "./testing/vercel-sandbox-fake.js";
import { vercelSandboxLayer } from "./vercel-sdk.js";

const SESSION = "sbs_fixture";
const NAME = "luke-native-fixture";
const SECRET_ENV = "fixture-secret-env-value";
const CREATED_AT = Date.UTC(2026, 10, 5);

const DRIVE_NAME_MOST = 64;

const RUNNING_SANDBOX = {
  name: NAME,
  status: "running",
  currentSessionId: SESSION,
  createdAt: CREATED_AT,
} as const;

const CREATE_ASK = {
  name: NAME,
  from: { image: "agent-image:fixture" },
  tags: {},
  vcpus: 2,
  env: { SECRET: SECRET_ENV },
} as const;

type Responder = (url: string, init: RequestInit) => Response | Promise<Response>;

function apiOver(respond: Responder) {
  const under = Layer.mergeAll(FetchHttpClient.layer, sandboxFetchOver(respond));

  return Effect.provide(Effect.service(Sandbox), Layer.provide(vercelSandboxLayer, under));
}

function resumableSandbox(first: string) {
  const state = { current: first, stopped: new Set<string>() };
  const asked: string[] = [];

  const respond: Responder = (url) => {
    const path = new URL(url).pathname;
    asked.push(path);
    const session = /\/sandboxes\/sessions\/([^/]+)\//u.exec(path)?.[1];

    if (session === undefined && !path.endsWith(`/${NAME}`)) {
      return Response.json(
        { error: { code: "not_found", message: "no such sandbox" } },
        { status: 404 },
      );
    }

    if (session === undefined) {
      return Response.json(sandboxFound({ ...RUNNING_SANDBOX, currentSessionId: state.current }));
    }

    if (state.stopped.has(session)) {
      return Response.json(
        { error: { code: "sandbox_stopped", message: "the session stopped" } },
        { status: 410 },
      );
    }

    if (path.endsWith("/stop")) {
      state.stopped.add(session);

      return Response.json(sessionAnswered({ id: session, status: "stopped" }));
    }

    return commandRunStreamed(
      { id: "cmd_fixture", sessionId: session },
      { exitCode: 0, stdout: "", stderr: "" },
    );
  };

  const resumedAs = (next: string) => {
    state.stopped.add(state.current);
    state.current = next;
  };

  const lookups = () => asked.filter((path) => !path.includes("/sessions/")).length;
  const sentTo = (session: string) => asked.filter((path) => path.includes(`/${session}/`)).length;

  return { respond, asked, resumedAs, lookups, sentTo };
}

const SOURCE = "luke-native-source";

const FORK_ASK = {
  ...CREATE_ASK,
  drive: { fork: { ownedBy: SOURCE }, at: "/workspace" },
} as const;

function detachingSource(attachedOn: (read: number) => boolean) {
  const forkedWhileHeld: boolean[] = [];
  const state = { reads: 0, forkedWhileHeld };
  const waiting = new Map<number, () => void>();

  const respond: Responder = (url, init) => {
    const path = new URL(url).pathname;
    const drive = /\/drives\/([^/]+)(\/fork)?$/u.exec(path);
    const held = attachedOn(state.reads);

    if (drive?.[1] === `${SOURCE}-drive` && drive[2] !== undefined) {
      state.forkedWhileHeld.push(held);

      return Response.json(driveAnswered({ id: "drv_fork", name: `${NAME}-drive` }));
    }

    if (drive?.[1] === `${SOURCE}-drive`) {
      state.reads += 1;
      waiting.get(state.reads)?.();
      const answered = driveAnswered({ id: "drv_source", name: drive[1] });

      return Response.json(
        attachedOn(state.reads)
          ? { drive: { ...answered.drive, currentSessionId: "sbs_source" } }
          : answered,
      );
    }

    if (init.method === "POST" && path.endsWith("/sandboxes")) {
      return Response.json(sandboxFound(RUNNING_SANDBOX));
    }

    return Response.json({ error: { code: "not_found", message: "none" } }, { status: 404 });
  };

  const read = (count: number) =>
    Effect.promise(
      () =>
        new Promise<void>((resolve) => {
          if (state.reads >= count) resolve();
          else waiting.set(count, resolve);
        }),
    );

  return { respond, read, state };
}

const TRUE = { command: "true", args: [] } as const;

function detailOf(failure: SandboxError): string | undefined {
  return Predicate.isTagged(failure, "SandboxUnavailable") ? failure.detail : undefined;
}

it.effect("a secret Vercel or a cause echoes back is redacted from the detail", () =>
  Effect.gen(function* () {
    const echoed = `env SECRET=${SECRET_ENV} under Bearer ${fixtureToken()}`;

    const refusing = yield* apiOver(() =>
      Response.json({ error: { code: "bad_request", message: echoed } }, { status: 400 }),
    );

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

it.effect("a deployment's prefix never pushes a drive name past Vercel's limit", () =>
  Effect.gen(function* () {
    const prefixed = `pv52c6a7-agent-workspace-drive-${"0".repeat(32)}`;
    const asked: string[] = [];

    const api = yield* apiOver((url) => {
      const drive = new URL(url).pathname.split("/drives/")[1] ?? "";
      asked.push(drive);

      return drive.length > DRIVE_NAME_MOST
        ? Response.json({ error: { code: "bad_request", message: "name" } }, { status: 400 })
        : Response.json({ error: { code: "not_found", message: "gone" } }, { status: 404 });
    });

    yield* api.delete(prefixed);
    assert.ok(asked.some((drive) => drive.length > 0));
  }),
);

it.effect("a command started as a user carries its env's values outside its arguments", () =>
  Effect.gen(function* () {
    const sent: { args?: readonly string[]; command?: string; env?: Record<string, string> }[] = [];

    const api = yield* apiOver(async (url, init) => {
      if (!new URL(url).pathname.endsWith("/cmd"))
        return Response.json(sandboxFound(RUNNING_SANDBOX));
      sent.push(JSON.parse(String(init.body)));

      return Response.json(
        commandAnswered({ id: "cmd_fixture", sessionId: SESSION, exitCode: null }),
      );
    });

    yield* api.start(NAME, {
      user: "agent",
      command: "node",
      args: ["runner.mjs"],
      cwd: "/workspace",
      env: { SECRET: SECRET_ENV },
    });

    const [command] = sent;
    assert.ok(command !== undefined);
    assert.equal(JSON.stringify([command.command, command.args]).includes(SECRET_ENV), false);
    assert.equal(command.env?.SECRET, SECRET_ENV);
  }),
);

it.effect("commands on one running session look its sandbox up only once", () =>
  Effect.gen(function* () {
    const sandbox = resumableSandbox(SESSION);
    const api = yield* apiOver(sandbox.respond);
    const running = { name: NAME, running: SESSION };

    yield* api.run(running, TRUE);
    yield* api.run(running, TRUE);

    assert.equal(sandbox.lookups(), 1);
    assert.equal(sandbox.sentTo(SESSION), 2);
  }),
);

it.effect("a session's handle never reaches the session a stop and resume made", () =>
  Effect.gen(function* () {
    const sandbox = resumableSandbox("sbs_first");
    const api = yield* apiOver(sandbox.respond);
    yield* api.run({ name: NAME, running: "sbs_first" }, TRUE);
    sandbox.resumedAs("sbs_second");
    const toFirst = sandbox.sentTo("sbs_first");

    yield* api.run({ name: NAME, running: "sbs_second" }, TRUE);

    assert.equal(sandbox.sentTo("sbs_first"), toFirst);
    assert.equal(sandbox.sentTo("sbs_second"), 1);
    const stale = yield* Effect.flip(api.run({ name: NAME, running: "sbs_first" }, TRUE));
    assert.equal(stale._tag, "SandboxGone");
    const elsewhere = { name: "another-sandbox", running: "sbs_second" };
    const misnamed = yield* Effect.flip(api.run(elsewhere, TRUE));
    assert.equal(misnamed._tag, "SandboxGone");
    assert.equal(sandbox.sentTo("sbs_second"), 1);
    yield* api.stop({ name: NAME, running: "sbs_second" });
    sandbox.resumedAs("sbs_third");
    const stopped = yield* Effect.flip(api.run({ name: NAME, running: "sbs_second" }, TRUE));
    assert.equal(stopped._tag, "SandboxGone");
    yield* api.run({ name: NAME, running: "sbs_third" }, TRUE);
    assert.equal(sandbox.sentTo("sbs_third"), 1);
  }),
);

it.effect("a drive is forked only once Vercel no longer holds it attached to a sandbox", () =>
  Effect.gen(function* () {
    const heldReads = 2;
    const source = detachingSource((read) => read <= heldReads);
    const api = yield* apiOver(source.respond);
    const opening = yield* Effect.forkChild(api.getOrCreate(FORK_ASK));

    for (let read = 1; read <= heldReads; read += 1) {
      yield* Effect.raceFirst(source.read(read), Fiber.await(opening));
      yield* TestClock.adjust("1 second");
    }

    yield* Fiber.join(opening);
    assert.deepEqual(source.state.forkedWhileHeld, [false]);
  }),
);

it.effect("a drive Vercel never lets go of is not forked, and the open may be taken again", () =>
  Effect.gen(function* () {
    const source = detachingSource(() => true);
    const api = yield* apiOver(source.respond);
    const opening = yield* Effect.forkChild(Effect.flip(api.getOrCreate(FORK_ASK)));

    yield* source.read(1);
    yield* TestClock.adjust("2 minutes");

    const failure = yield* Fiber.join(opening);
    assert.equal(failure._tag, "SandboxUnavailable");
    assert.equal(Predicate.isTagged(failure, "SandboxUnavailable") && failure.retryable, true);
    assert.deepEqual(source.state.forkedWhileHeld, []);
  }),
);

it.effect(
  "a drive that reattaches after the wait is not forked, and the open may be taken again",
  () =>
    Effect.gen(function* () {
      const source = detachingSource((read) => read === 2);
      const api = yield* apiOver(source.respond);

      const failure = yield* Effect.flip(api.getOrCreate(FORK_ASK));
      assert.equal(Predicate.isTagged(failure, "SandboxUnavailable") && failure.retryable, true);
      assert.deepEqual(source.state.forkedWhileHeld, []);
    }),
);

it.effect("a standing sandbox is resumed though the drive it would fork from is gone", () =>
  Effect.gen(function* () {
    const api = yield* apiOver((url) =>
      new URL(url).pathname.includes("/drives/")
        ? Response.json({ error: { code: "not_found", message: "gone" } }, { status: 404 })
        : Response.json(sandboxFound(RUNNING_SANDBOX)),
    );

    const opened = yield* api.getOrCreate(FORK_ASK);
    assert.equal(opened.name, NAME);
  }),
);

it.effect("a sandbox Vercel says has no snapshot to resume is cleared and created afresh", () =>
  Effect.gen(function* () {
    const state = { deleted: false, created: false };

    const api = yield* apiOver((url, init) => {
      const address = new URL(url);
      const named = address.pathname.endsWith(`/sandboxes/${NAME}`);

      if (init.method === "POST" && address.pathname.endsWith("/sandboxes")) {
        state.created = true;

        return Response.json(sandboxFound(RUNNING_SANDBOX));
      }

      if (named && init.method === "DELETE") {
        state.deleted = true;

        return Response.json(sandboxFound({ ...RUNNING_SANDBOX, status: "stopped" }));
      }

      if (named && !state.deleted && address.searchParams.get("resume") === "true") {
        return Response.json(
          {
            error: {
              code: "snapshot_not_found",
              message: "Cannot resume sandbox: no snapshot available.",
            },
          },
          { status: 400 },
        );
      }

      if (named && !state.deleted) {
        return Response.json(sandboxFound({ ...RUNNING_SANDBOX, status: "stopped" }));
      }

      return Response.json({ error: { code: "not_found", message: "none" } }, { status: 404 });
    });

    const { vcpus: _vcpus, ...unsized } = CREATE_ASK;
    const opened = yield* api.getOrCreate(unsized);

    assert.equal(opened.name, NAME);
    assert.deepEqual(state, { deleted: true, created: true });
  }),
);

it.effect("a running session handed back seconds before its timeout is extended past a lease", () =>
  Effect.gen(function* () {
    const ranFor = 28 * 60_000;
    const left = 5_000;
    yield* TestClock.setTime(CREATED_AT + ranFor - left);
    const extended: number[] = [];

    const api = yield* apiOver(async (url, init) => {
      const path = new URL(url).pathname;

      if (path.endsWith(`/sessions/${SESSION}/extend-timeout`)) {
        const { duration } = JSON.parse(String(init.body));
        extended.push(duration);

        return Response.json(
          sessionAnswered({
            id: SESSION,
            status: "running",
            createdAt: CREATED_AT,
            timeout: ranFor + duration,
          }),
        );
      }

      return Response.json(sandboxFound({ ...RUNNING_SANDBOX, timeout: ranFor }));
    });

    const { vcpus: _vcpus, ...unsized } = CREATE_ASK;
    yield* api.getOrCreate(unsized);

    assert.deepEqual(extended, [10 * 60_000 - left]);
  }),
);

it.effect("a delete that keeps snapshots leaves the snapshots taken of the sandbox", () =>
  Effect.gen(function* () {
    const deletes: URL[] = [];

    const api = yield* apiOver((url, init) => {
      const asked = new URL(url);

      if (init.method === "DELETE") {
        deletes.push(asked);

        return Response.json(sandboxDeleted(RUNNING_SANDBOX));
      }

      return asked.pathname.endsWith(`/sandboxes/${NAME}`)
        ? Response.json(sandboxFound(RUNNING_SANDBOX))
        : Response.json({ error: { code: "not_found", message: "gone" } }, { status: 404 });
    });

    yield* api.delete(NAME, SNAPSHOTS_KEPT);
    yield* api.delete(NAME);

    assert.deepEqual(
      deletes.map((each) => each.searchParams.get("deleteOrphanSnapshots")),
      [null, "true"],
    );
  }),
);
