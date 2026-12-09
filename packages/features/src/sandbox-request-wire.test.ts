import assert from "node:assert/strict";
import { Schema } from "effect";
import { test } from "vitest";
import {
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  SANDBOX_VM_WANTED,
  sandboxOutcomeSchema,
  sandboxRequestSchema,
} from "./sandbox-request-wire.js";

const CLAIM_LIMIT_BYTES = 4_400_000;

const MAX_LISTED = 1_000;

const PATH_LIMIT_CHARS = 4_096;

const RAW_FILES_LIMIT_BYTES = 3 * 1024 * 1024;

const decodeRequest = Schema.decodeUnknownResult(sandboxRequestSchema);

const decodeOutcome = Schema.decodeUnknownResult(sandboxOutcomeSchema);

const base64Of = (bytes: number) => Buffer.alloc(bytes, 7).toString("base64");

const fileAt = (path: string, bytes: number) => ({
  path,
  contents: base64Of(bytes),
  mode: 0o644,
  owner: "agent",
});

const writeFiles = (files: readonly ReturnType<typeof fileAt>[]) => ({
  kind: SANDBOX_REQUEST_KIND.WRITE_FILES,
  args: { files },
});

const vms = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    name: `agent-${index}`,
    state: SANDBOX_VM_STATE.STOPPED,
  }));

const wanted = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    name: `agent-${index}`,
    state: SANDBOX_VM_WANTED.DELETED,
  }));

const reportAnswer = (count: number) => ({
  outcome: SANDBOX_OUTCOME.DONE,
  answer: { kind: SANDBOX_REQUEST_KIND.REPORT, wanted: wanted(count) },
});

test("a request whose claim would pass the claim limit is refused, and one at the limits is taken", () => {
  const longPath = `/${"p".repeat(PATH_LIMIT_CHARS - 1)}`;

  const metadataHeavy = Array.from({ length: MAX_LISTED }, (_, index) =>
    fileAt(`/${String(index).padStart(4, "0")}${"p".repeat(3_995)}`, 3_000),
  );

  assert.ok(metadataHeavy.length * 3_000 <= RAW_FILES_LIMIT_BYTES);
  assert.ok(JSON.stringify(writeFiles(metadataHeavy)).length > CLAIM_LIMIT_BYTES);
  assert.equal(decodeRequest(writeFiles(metadataHeavy))._tag, "Failure", "metadata over the limit");
  assert.equal(
    decodeRequest(writeFiles([fileAt(`${longPath}x`, 1)]))._tag,
    "Failure",
    "a path over its limit",
  );
  assert.equal(
    decodeRequest(writeFiles(Array.from({ length: MAX_LISTED + 1 }, () => fileAt("/a", 1))))._tag,
    "Failure",
    "a file over the count",
  );
  assert.equal(
    decodeRequest({ kind: SANDBOX_REQUEST_KIND.REPORT, args: { vms: vms(MAX_LISTED + 1) } })._tag,
    "Failure",
    "a report over the count",
  );
  assert.equal(decodeOutcome(reportAnswer(MAX_LISTED + 1))._tag, "Failure", "an answer over");

  assert.equal(
    decodeRequest(writeFiles([fileAt(longPath, RAW_FILES_LIMIT_BYTES)]))._tag,
    "Success",
    "the largest single file at the longest path",
  );
  assert.equal(
    decodeRequest({ kind: SANDBOX_REQUEST_KIND.REPORT, args: { vms: vms(MAX_LISTED) } })._tag,
    "Success",
  );
  assert.equal(decodeOutcome(reportAnswer(MAX_LISTED))._tag, "Success");
});
