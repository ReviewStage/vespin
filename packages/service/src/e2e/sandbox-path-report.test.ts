import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import {
  readSandboxPathReport,
  SANDBOX_PATH_OUTCOME,
  SANDBOX_PATH_STEP,
  type SandboxPathReport,
  writeSandboxPathReport,
} from "./sandbox-path-report.js";

const NAMESPACE = "preview-1-";

const started: SandboxPathReport = {
  runId: "run-1",
  namespace: NAMESPACE,
  startedAt: "2026-12-08T02:00:00.000Z",
  outcome: SANDBOX_PATH_OUTCOME.RUNNING,
  next: SANDBOX_PATH_STEP.MACHINES_FREE,
  leaseUntil: 0,
  ids: { instanceIds: [], snapshotIds: [] },
  steps: [],
  gone: [],
};

const agentStarted: SandboxPathReport = {
  ...started,
  next: SANDBOX_PATH_STEP.TURN_SETTLED,
  ids: { agentId: "agent-1", instanceIds: ["m_agent"], snapshotIds: [] },
};

it.effect("a write from an older read of the report is refused and the newer report stands", () =>
  Effect.gen(function* () {
    const first = yield* writeSandboxPathReport(Option.none(), started);
    const older = Option.flatMap(first, (stored) => stored.etag);

    yield* writeSandboxPathReport(older, agentStarted);
    const stale = yield* writeSandboxPathReport(older, started);
    const read = yield* readSandboxPathReport(NAMESPACE);

    assert.ok(Option.isNone(stale));
    assert.equal(Option.getOrThrow(read).report.next, SANDBOX_PATH_STEP.TURN_SETTLED);
  }).pipe(Effect.provide(memoryBlobStore().layer)),
);
