import assert from "node:assert/strict";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { Redacted } from "effect";
import { describe, it } from "vitest";
import type { PageSandbox } from "../pages/page-links.js";
import {
  mintPreviewHandoff,
  mintPreviewSession,
  readPreviewHandoff,
  readPreviewSession,
} from "./preview-links.js";

/**
 * A shared preview's tokens: a session cookie admits only the member and
 * agent it was minted for, until it lapses, and a handoff never stands in
 * for one.
 * Synthetic keys, accounts, and agents throughout.
 */

const SANDBOX: PageSandbox = {
  origin: PAGE_SANDBOX_ORIGIN,
  key: Redacted.make("synthetic-preview-key-for-tests-only-00000"),
  appOrigins: ["https://app.test"],
};

const MEMBER = { userId: "user-1", agentId: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21" };
const NOW = 1_000_000;

describe("preview links", () => {
  it("admits the member a session was minted for, and nothing a handoff, another key, or time changed", () => {
    const session = mintPreviewSession(SANDBOX, MEMBER, NOW);
    assert.deepEqual(readPreviewSession(SANDBOX, session, NOW + 1), MEMBER);
    const otherKey = { ...SANDBOX, key: Redacted.make("another-synthetic-preview-key-000000000") };
    assert.equal(readPreviewSession(otherKey, session, NOW + 1), undefined);
    assert.equal(readPreviewSession(SANDBOX, session, NOW + 9 * 60 * 60 * 1000), undefined);
    const handoff = mintPreviewHandoff(SANDBOX, MEMBER, NOW);
    assert.equal(readPreviewSession(SANDBOX, handoff, NOW + 1), undefined);
    assert.deepEqual(readPreviewHandoff(SANDBOX, handoff, NOW + 1), MEMBER);
  });
});
