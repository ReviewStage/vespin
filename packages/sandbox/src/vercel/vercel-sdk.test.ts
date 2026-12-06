import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Layer, Predicate } from "effect";
import { FetchHttpClient } from "effect/http";
import { Sandbox } from "../sandbox.js";
import type { SandboxError } from "../vocabulary.js";
import {
  commandAnswered,
  fixtureToken,
  sandboxFetchOver,
  sandboxFound,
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
