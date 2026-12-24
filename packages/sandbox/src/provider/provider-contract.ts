import { assert, describe, it } from "@effect/vitest";
import { Duration, Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import {
  type OpenedSandbox,
  SANDBOX_ROUTED_PORT,
  SANDBOX_STATUS,
  type SandboxCreate,
  UP_STATUSES,
} from "../vocabulary.js";
import type { SandboxProvider } from "./sandbox-provider.js";

const ASK: SandboxCreate = {
  label: "contract-fixture",
  from: { blank: true },
  tags: {},
  env: { FROM_CREATE: "created" },
};

const MISSING = "contract-missing";

const FILE = {
  path: "/tmp/contract/bytes",
  contents: new Uint8Array([0, 255, 10, 13, 128, 65]),
  mode: 0o644,
};

const READ_AT_MOST = 1024;

const placeOf = ({ name, running }: OpenedSandbox) => ({ name, running });

export function sandboxProviderContract(provider: string, opened: () => SandboxProvider): void {
  describe(`${provider} keeps the sandbox provider contract`, () => {
    it.effect("a created sandbox is up and found by the name it came back with", () =>
      Effect.gen(function* () {
        const sandboxes = opened();
        const made = yield* sandboxes.create(ASK);
        const found = yield* sandboxes.find(made.name);

        assert.isTrue(UP_STATUSES.has(found?.status));
        assert.deepStrictEqual(
          { name: found?.name, running: found?.running },
          { name: made.name, running: made.running },
        );
      }),
    );

    it.effect("a sandbox that does not stand is found and started as undefined", () =>
      Effect.gen(function* () {
        const sandboxes = opened();

        assert.isUndefined(yield* sandboxes.find(MISSING));
        assert.isUndefined(yield* sandboxes.start(MISSING));
      }),
    );

    it.effect("every use of a sandbox that does not stand fails as SandboxGone", () =>
      Effect.gen(function* () {
        const sandboxes = opened();

        const failures = yield* Effect.all([
          Effect.flip(sandboxes.stop(MISSING)),
          Effect.flip(sandboxes.run(MISSING, { command: "true", args: [] })),
          Effect.flip(sandboxes.writeFiles(MISSING, [FILE])),
          Effect.flip(sandboxes.readFile(MISSING, FILE.path, READ_AT_MOST)),
          Effect.flip(sandboxes.openPort(MISSING, SANDBOX_ROUTED_PORT)),
          ...(sandboxes.snapshot === undefined ? [] : [Effect.flip(sandboxes.snapshot(MISSING))]),
        ]);

        for (const failure of failures) assert.strictEqual(failure._tag, "SandboxGone");
      }),
    );

    it.effect("a stopped sandbox still stands, runs nothing, and starts with its files", () =>
      Effect.gen(function* () {
        const sandboxes = opened();
        const made = yield* sandboxes.create(ASK);
        yield* sandboxes.writeFiles(placeOf(made), [FILE]);
        yield* sandboxes.stop(placeOf(made));

        const stopped = yield* sandboxes.find(made.name);
        assert.strictEqual(stopped?.status, SANDBOX_STATUS.STOPPED);
        assert.isUndefined(stopped?.running);

        const refused = yield* Effect.flip(
          sandboxes.run(placeOf(made), { command: "true", args: [] }),
        );

        assert.strictEqual(refused._tag, "SandboxGone");

        const started = yield* sandboxes.start(made.name);
        assert.isDefined(started);
        assert.strictEqual(started.name, made.name);
        assert.deepStrictEqual(
          yield* sandboxes.readFile(placeOf(started), FILE.path, READ_AT_MOST),
          FILE.contents,
        );
      }),
    );

    it.effect("starting a sandbox that is up leaves it running as it was", () =>
      Effect.gen(function* () {
        const sandboxes = opened();
        const made = yield* sandboxes.create(ASK);
        const started = yield* sandboxes.start(made.name);

        assert.strictEqual(started?.running, made.running);
      }),
    );

    it.effect("a destroyed sandbox is gone, and destroying it again succeeds", () =>
      Effect.gen(function* () {
        const sandboxes = opened();
        const made = yield* sandboxes.create(ASK);
        yield* sandboxes.destroy(made.name);
        yield* sandboxes.destroy(made.name);

        assert.isUndefined(yield* sandboxes.find(made.name));
      }),
    );

    it.effect("a command that exits nonzero answers its exit code and both outputs", () =>
      Effect.gen(function* () {
        const sandboxes = opened();
        const made = yield* sandboxes.create(ASK);

        const ran = yield* sandboxes.run(placeOf(made), {
          command: "sh",
          args: ["-c", "printf out; printf err >&2; exit 3"],
        });

        assert.deepStrictEqual(ran, { exitCode: 3, stdout: "out", stderr: "err" });
      }),
    );

    it.effect("a command reads the environment of its sandbox and its own", () =>
      Effect.gen(function* () {
        const sandboxes = opened();
        const made = yield* sandboxes.create(ASK);

        const ran = yield* sandboxes.run(placeOf(made), {
          command: "printenv",
          args: ["FROM_CREATE", "FROM_COMMAND"],
          env: { FROM_COMMAND: "asked" },
        });

        assert.deepStrictEqual(ran, { exitCode: 0, stdout: "created\nasked\n", stderr: "" });
      }),
    );

    it.effect("a command that outlasts its bound is stopped and answers exit 124", () =>
      Effect.gen(function* () {
        const sandboxes = opened();
        const made = yield* sandboxes.create(ASK);

        const running = yield* Effect.forkChild(
          sandboxes.run(placeOf(made), {
            command: "sleep",
            args: ["infinity"],
            within: Duration.minutes(1),
          }),
        );

        yield* TestClock.adjust(Duration.minutes(2));

        assert.strictEqual((yield* Fiber.join(running)).exitCode, 124);
      }),
    );

    it.effect("a file reads back as the bytes last written, cut at the bound", () =>
      Effect.gen(function* () {
        const sandboxes = opened();
        const place = placeOf(yield* sandboxes.create(ASK));
        yield* sandboxes.writeFiles(place, [{ ...FILE, contents: new Uint8Array([1]) }]);
        yield* sandboxes.writeFiles(place, [FILE]);

        assert.deepStrictEqual(
          yield* sandboxes.readFile(place, FILE.path, READ_AT_MOST),
          FILE.contents,
        );
        assert.deepStrictEqual(
          yield* sandboxes.readFile(place, FILE.path, 2),
          FILE.contents.slice(0, 2),
        );
        assert.isUndefined(yield* sandboxes.readFile(place, "/tmp/contract/none", READ_AT_MOST));
      }),
    );

    it.effect("an open port answers the port asked for at a URL that holds no token", () =>
      Effect.gen(function* () {
        const sandboxes = opened();
        const made = yield* sandboxes.create(ASK);
        const route = yield* sandboxes.openPort(placeOf(made), SANDBOX_ROUTED_PORT);

        assert.strictEqual(route.port, SANDBOX_ROUTED_PORT);
        assert.strictEqual(new URL(route.url).search, "");
      }),
    );

    it.effect("a sandbox created from a snapshot holds the files it was taken with", () =>
      Effect.gen(function* () {
        const sandboxes = opened();

        if (sandboxes.snapshot === undefined) return;
        const source = yield* sandboxes.create(ASK);
        yield* sandboxes.writeFiles(placeOf(source), [FILE]);
        yield* sandboxes.stop(placeOf(source));
        const resumed = yield* sandboxes.start(source.name);
        assert.isDefined(resumed);
        const { id } = yield* sandboxes.snapshot(placeOf(resumed));
        const after = yield* sandboxes.start(source.name);

        if (after !== undefined) {
          yield* sandboxes.writeFiles(placeOf(after), [{ ...FILE, contents: new Uint8Array([1]) }]);
        }

        const restored = yield* sandboxes.create({
          ...ASK,
          label: "contract-restored",
          from: { snapshotId: id },
        });

        assert.deepStrictEqual(
          yield* sandboxes.readFile(placeOf(restored), FILE.path, READ_AT_MOST),
          FILE.contents,
        );
      }),
    );
  });
}
