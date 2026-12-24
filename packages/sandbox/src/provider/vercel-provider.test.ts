import { assert, it } from "@effect/vitest";
import { Duration, Effect, Redacted } from "effect";
import { BeforeSandboxDelete } from "../sandbox.js";
import type { SandboxCreate } from "../vocabulary.js";
import { sandboxProviderContract } from "./provider-contract.js";
import { vercelProvider } from "./vercel-provider.js";
import { type VercelTransport, vercelRefused, vercelTransport } from "./vercel-transport-fake.js";

const TOKEN = "fixture-token";

const ASK: SandboxCreate = { label: "native-fixture", from: { blank: true }, tags: {}, env: {} };

function vercelOn(transport: VercelTransport) {
  return vercelProvider({
    credentials: {
      token: Redacted.make(TOKEN),
      teamId: "team_fixture",
      projectId: "prj_fixture",
    },
    fetch: transport.fetch,
  });
}

sandboxProviderContract("Vercel's own SDK", () => vercelOn(vercelTransport()));

it.effect.each([
  { status: 401, code: "forbidden", said: "Not authorized", tag: "SandboxCredentialRefused" },
  { status: 402, code: "payment_required", said: "Upgrade", tag: "SandboxPlanLimit" },
  { status: 409, code: "conflict", said: "The name is taken", tag: "SandboxNameTaken" },
  { status: 410, code: "snapshot_not_found", said: "Gone", tag: "SnapshotGone" },
  { status: 410, code: "gone", said: "Snapshot snap_fixture has expired", tag: "SnapshotGone" },
  { status: 400, code: "bad_request", said: "Invalid", tag: "SandboxUnavailable" },
  { status: 503, code: "unavailable", said: "Busy", tag: "SandboxUnavailable" },
])("a create Vercel answers $status $code fails as $tag", ({ status, code, said, tag }) =>
  Effect.gen(function* () {
    const sandboxes = vercelOn(vercelTransport(() => vercelRefused(status, code, said)));

    assert.strictEqual((yield* Effect.flip(sandboxes.create(ASK)))._tag, tag);
  }),
);

it.effect.each([
  { status: 422, code: "sandbox_stopping", tag: "SandboxEnding" },
  { status: 422, code: "sandbox_snapshotting", tag: "SandboxEnding" },
  { status: 410, code: "sandbox_stopped", tag: "SandboxGone" },
])("a command Vercel answers $code fails as $tag and wakes nothing", ({ status, code, tag }) =>
  Effect.gen(function* () {
    const transport = vercelTransport(({ path }) =>
      path.endsWith("/cmd") ? vercelRefused(status, code, "Refused") : undefined,
    );

    const sandboxes = vercelOn(transport);
    const made = yield* sandboxes.create(ASK);
    const failure = yield* Effect.flip(sandboxes.run(made, { command: "true", args: [] }));

    assert.strictEqual(failure._tag, tag);
    assert.isFalse(transport.requests.some(({ query }) => query.get("resume") === "true"));
  }),
);

it.effect("a command whose sandbox stops under it fails as SandboxGone", () =>
  Effect.gen(function* () {
    const command = {
      id: "cmd_fixture",
      name: "true",
      args: [],
      cwd: "/",
      sessionId: "sbx_fixture",
      exitCode: null,
      startedAt: 0,
    };

    const lines = [
      { command },
      { stream: "error", data: { code: "sandbox_stopped", message: "The sandbox has stopped" } },
    ];

    const sandboxes = vercelOn(
      vercelTransport(({ path }) =>
        path.endsWith("/cmd")
          ? new Response(lines.map((line) => `${JSON.stringify(line)}\n`).join(""), {
              headers: { "content-type": "application/x-ndjson" },
            })
          : undefined,
      ),
    );

    const made = yield* sandboxes.create(ASK);
    const failure = yield* Effect.flip(sandboxes.run(made, { command: "true", args: [] }));

    assert.strictEqual(failure._tag, "SandboxGone");
  }),
);

it.effect("a refusal that repeats a credential never says it", () =>
  Effect.gen(function* () {
    const secret = "vca_FixtureFixtureFixture0123456789";

    const sandboxes = vercelOn(
      vercelTransport(() => vercelRefused(401, "forbidden", `token ${secret} is not valid`)),
    );

    const failure = yield* Effect.flip(sandboxes.find("native-fixture"));

    assert.strictEqual(failure._tag, "SandboxCredentialRefused");
    assert.notInclude(failure.message, secret);
  }),
);

it.effect("a file read from a sandbox deleted elsewhere is SandboxGone, never a missing file", () =>
  Effect.gen(function* () {
    let isDeleted = false;

    const sandboxes = vercelOn(
      vercelTransport(() => (isDeleted ? vercelRefused(404, "not_found", "Not found") : undefined)),
    );

    const made = yield* sandboxes.create(ASK);
    isDeleted = true;
    const failure = yield* Effect.flip(sandboxes.readFile(made, "/tmp/fixture", 1));

    assert.strictEqual(failure._tag, "SandboxGone");
  }),
);

it.effect("a destroy bills the sandbox first and keeps only a snapshot someone saved", () =>
  Effect.gen(function* () {
    const transport = vercelTransport();
    const sandboxes = vercelOn(transport);
    const billedAfter: number[] = [];

    const destroyed = (name: string) =>
      sandboxes
        .destroy(name)
        .pipe(
          Effect.provideService(BeforeSandboxDelete, () =>
            Effect.sync(() => void billedAfter.push(transport.requests.length)),
          ),
        );

    const deletes = () =>
      transport.requests
        .filter(({ method }) => method === "DELETE")
        .map(({ query }) => query.get("deleteOrphanSnapshots"));

    const plain = yield* sandboxes.create(ASK);
    yield* destroyed(plain.name);
    assert.deepStrictEqual(billedAfter, [1]);
    assert.deepStrictEqual(deletes(), ["true"]);

    const forked = yield* sandboxes.create(ASK);
    assert.isDefined(sandboxes.snapshot);
    yield* sandboxes.snapshot(forked);
    yield* destroyed(forked.name);
    assert.deepStrictEqual(deletes(), ["true", null]);
  }),
);

it.live("a command that outlasts its bound is killed at Vercel, not only given up on", () =>
  Effect.gen(function* () {
    const transport = vercelTransport();
    const sandboxes = vercelOn(transport);
    const made = yield* sandboxes.create(ASK);

    yield* sandboxes.run(made, {
      command: "sleep",
      args: ["infinity"],
      within: Duration.millis(250),
    });

    const kill = transport.requests.find(({ path }) => path.endsWith("/kill"));

    assert.deepStrictEqual(JSON.parse(kill?.body.toString() ?? "null"), { signal: 9 });
  }),
);
