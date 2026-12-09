import { vercel } from "@computesdk/vercel";
import { assert, it } from "@effect/vitest";
import { APIError, Sandbox as VercelSandbox } from "@vercel/sandbox";
import { Effect, Predicate } from "effect";
import { afterEach, vi } from "vitest";
import { computeSandbox } from "../compute-sandbox.js";
import type { SandboxError } from "../vocabulary.js";
import { vercelRefusal } from "./refusals.js";

const NAME = "agent-sandbox-fixture";

const AT = Date.UTC(2026, 11, 9);

const CREATE_ASK = { label: NAME, from: { blank: true }, tags: {}, env: {} } as const;

const RESTORE_ASK = { ...CREATE_ASK, from: { snapshotId: "snap_fixture" } } as const;

afterEach(() => {
  vi.restoreAllMocks();
});

function answered(status: number, code: string, message: string) {
  return new APIError(new Response(null, { status }), {
    message: `Status code ${status} is not ok: ${message}`,
    json: { error: { code, message } },
  });
}

const SESSION = {
  id: "sbx_session_fixture",
  memory: 4096,
  vcpus: 2,
  region: "iad1",
  timeout: 60_000,
  status: "running",
  requestedAt: AT,
  createdAt: AT,
  cwd: "/vercel/sandbox",
  updatedAt: AT,
} as const;

function runningBox() {
  return new VercelSandbox({
    routes: [],
    session: SESSION,
    sandbox: {
      name: NAME,
      persistent: false,
      createdAt: AT,
      updatedAt: AT,
      currentSessionId: "sbx_session_fixture",
      status: "running",
    },
  });
}

function vercelSandbox() {
  return computeSandbox(
    vercel({ token: "fixture-token", teamId: "team_fixture", projectId: "prj_fixture" }),
    { name: "vercel", classify: vercelRefusal, vcpus: 2 },
  );
}

function failed(failure: SandboxError) {
  return {
    tag: failure._tag,
    retryable: Predicate.isTagged(failure, "SandboxUnavailable") ? failure.retryable : undefined,
  };
}

it.effect("a lookup Vercel fails is unavailable, never read as a sandbox gone", () =>
  Effect.gen(function* () {
    vi.spyOn(VercelSandbox, "get").mockRejectedValue(answered(500, "internal", "try later"));

    const failure = yield* Effect.flip(vercelSandbox().get(NAME));

    assert.deepEqual(failed(failure), { tag: "SandboxUnavailable", retryable: true });
  }),
);

it.effect("a command Vercel never ran fails, never answering an exit", () =>
  Effect.gen(function* () {
    const box = runningBox();
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "runCommand").mockRejectedValue(answered(503, "unavailable", "busy"));

    const failure = yield* Effect.flip(vercelSandbox().run(NAME, { command: "true", args: [] }));

    assert.deepEqual(failed(failure), { tag: "SandboxUnavailable", retryable: true });
  }),
);

it.effect("a delete Vercel refuses fails, so the sandbox is never taken as released", () =>
  Effect.gen(function* () {
    const box = runningBox();
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "stop").mockResolvedValue({ ...SESSION, status: "stopped" });
    vi.spyOn(box, "delete").mockRejectedValue(answered(500, "internal", "try later"));

    const failure = yield* Effect.flip(vercelSandbox().delete(NAME));

    assert.deepEqual(failed(failure), { tag: "SandboxUnavailable", retryable: true });
  }),
);

it.effect.each([
  {
    said: "a rate limit whose words name a token is taken again, never a refused credential",
    ask: CREATE_ASK,
    refusal: answered(429, "rate_limited", "token bucket for this project is empty"),
    answer: { tag: "SandboxUnavailable", retryable: true },
  },
  {
    said: "a create from a snapshot Vercel cannot find is a gone snapshot",
    ask: RESTORE_ASK,
    refusal: answered(404, "not_found", "not found"),
    answer: { tag: "SnapshotGone", retryable: undefined },
  },
])("$said", ({ ask, refusal, answer }) =>
  Effect.gen(function* () {
    vi.spyOn(VercelSandbox, "create").mockRejectedValue(refusal);

    const failure = yield* Effect.flip(vercelSandbox().create(ask));

    assert.deepEqual(failed(failure), answer);
  }),
);
