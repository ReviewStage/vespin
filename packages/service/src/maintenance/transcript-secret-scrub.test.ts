import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { replaceHeld, SCRUBBED_STORE } from "@repo/database/models/transcript-secret-scrub-store";
import { user } from "@repo/database/schemas/auth";
import { conversations, messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_KIND } from "@repo/database/storage-vocabulary";
import { getTestDB, openTaskAgent, startTask } from "@repo/database/testing";
import { MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Option, Redacted, Result } from "effect";
import { expect } from "vitest";
import { AGENT_KEY_RING } from "../testing/agent-credentials.js";
import { saveWorkspaceVariables } from "../workspace-environment/workspace-environment.js";
import {
  decodeScrubCursor,
  SCRUB_MODE,
  type ScrubBounds,
  type ScrubMode,
  scrubTranscriptSecrets,
} from "./transcript-secret-scrub.js";

const SECRET = "synthetic-deploy-value-0001";
const LONGER = `${SECRET}-and-more`;
const CONFIG = "synthetic-config-value-0002";
const DIGITS = "1765843200123456";
const WORDY = "staging-deploy-hostname";
const RING = Result.getOrThrow(parseKeyRing(AGENT_KEY_RING));

const OTHER_RING = Result.getOrThrow(
  parseKeyRing(Redacted.make(`2:${Buffer.alloc(32, 5).toString("base64")}`)),
);

const FIRST_ID = "00000000-0000-4000-8000-000000000000";

const workspaceAgent = Effect.fnUntraced(function* (name: string) {
  const userId = `user-${randomUUID()}`;
  const db = yield* Database;
  yield* db.insert(user).values({ id: userId, name, email: `${userId}@app.test` });
  const task = yield* startTask(userId, { name: "Deploy the site" });
  const agentId = yield* openTaskAgent(userId, task.workspaceId, task.id);
  const agent = Option.getOrThrow(yield* readAgent(userId, agentId));

  return { userId, workspaceId: task.workspaceId, conversationId: agent.conversationId };
});

const placed = Effect.fnUntraced(function* (
  userId: string,
  conversationId: string,
  seq: number,
  parts: typeof messages.$inferInsert.parts,
  id: string,
) {
  yield* (yield* Database).insert(messages).values({
    id,
    userId,
    conversationId,
    seq,
    clientId: randomUUID(),
    role: MESSAGE_ROLE.ASSISTANT,
    parts,
    placedAt: yield* DateTime.nowAsDate,
  });

  return id;
});

const said = (userId: string, conversationId: string, seq: number, text: string) =>
  placed(userId, conversationId, seq, [{ type: "text", text }], randomUUID());

const textOf = Effect.fnUntraced(function* (id: string) {
  const [row] = yield* (yield* Database)
    .select({ parts: messages.parts, revision: messages.revision })
    .from(messages)
    .where(eq(messages.id, id));

  return { text: JSON.stringify(row?.parts), revision: row?.revision ?? null };
});

const journalRevisionOf = Effect.fnUntraced(function* (conversationId: string) {
  const [row] = yield* (yield* Database)
    .select({ journalRevision: conversations.journalRevision })
    .from(conversations)
    .where(eq(conversations.id, conversationId));

  return row?.journalRevision;
});

const WHOLE: ScrubBounds = { conversations: 25, rows: 50, budgetMillis: 60_000 };

const ONE_BATCH_A_CALL: ScrubBounds = { conversations: 1, rows: 50, budgetMillis: 0 };

const ONE_ROW_A_CALL: ScrubBounds = { conversations: 25, rows: 1, budgetMillis: 0 };

const scrubbedThrough = Effect.fnUntraced(function* (mode: ScrubMode, bounds: ScrubBounds) {
  const answers: string[] = [];
  let cursor: string | undefined;

  for (let calls = 1; ; calls += 1) {
    const from = cursor === undefined ? undefined : Option.getOrThrow(decodeScrubCursor(cursor));
    const step = yield* scrubTranscriptSecrets(RING, mode, from, bounds);

    if (step.done) {
      answers.push(JSON.stringify(step.report));

      return { report: step.report, calls, answers };
    }

    answers.push(Buffer.from(step.cursor, "base64url").toString("utf8"));
    cursor = step.cursor;
  }
});

it.layer(getTestDB())("the one-off scrub of workspace secrets in stored transcripts", (it) => {
  it.effect(
    "counts without writing, then scrubs the workspace's own transcripts in batches until none hold a secret, and never answers a value",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const mine = yield* workspaceAgent("Ada");
        const theirs = yield* workspaceAgent("Theo");

        yield* saveWorkspaceVariables(RING, mine.userId, {
          workspaceId: mine.workspaceId,
          secret: true,
          variables: [
            { name: "CLOUDFLARE_API_TOKEN", value: SECRET },
            { name: "CLOUDFLARE_API_TOKEN_LONGER", value: LONGER },
            { name: "CLOUDFLARE_API_TOKEN_COPY", value: SECRET },
            { name: "SHORT", value: "abc123" },
            { name: "MARKER", value: "[redacted]" },
            { name: "WITH_NUL", value: "synthetic\u0000value-0003" },
            { name: "BUILD_DAY", value: DIGITS },
            { name: "DEPLOY_HOST", value: WORDY },
          ],
        });
        yield* saveWorkspaceVariables(OTHER_RING, mine.userId, {
          workspaceId: mine.workspaceId,
          secret: true,
          variables: [{ name: "SEALED_ELSEWHERE", value: "synthetic-unopened-value-0004" }],
        });
        yield* saveWorkspaceVariables(RING, mine.userId, {
          workspaceId: mine.workspaceId,
          secret: false,
          variables: [{ name: "DEPLOY_TARGET", value: CONFIG }],
        });

        const child = randomUUID();
        yield* db.insert(conversations).values({
          id: child,
          userId: mine.userId,
          kind: CONVERSATION_KIND.CHILD,
          parentConversationId: mine.conversationId,
        });

        const ticked = yield* placed(
          mine.userId,
          mine.conversationId,
          3,
          [{ type: "data-tick", data: { at: Number(DIGITS) } }],
          FIRST_ID,
        );

        const main = yield* said(mine.userId, mine.conversationId, 1, `deploy with ${SECRET} now`);
        const nested = yield* said(mine.userId, child, 1, `then ${LONGER}`);
        const config = yield* said(mine.userId, mine.conversationId, 2, `target ${CONFIG}`);
        const host = yield* said(mine.userId, mine.conversationId, 4, `connect to ${WORDY}`);
        const elsewhere = yield* said(theirs.userId, theirs.conversationId, 1, `a ${SECRET}`);

        const [turn] = yield* db
          .insert(turns)
          .values({
            userId: mine.userId,
            conversationId: mine.conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.FAILED,
            failureDetail: `exit 1: token ${SECRET} refused`,
          })
          .returning({ id: turns.id });

        const whole = yield* scrubbedThrough(SCRUB_MODE.DRY_RUN, WHOLE);
        const counted = yield* scrubbedThrough(SCRUB_MODE.DRY_RUN, ONE_BATCH_A_CALL);

        expect(whole.calls).toBe(1);
        expect(counted.calls).toBeGreaterThan(1);
        expect(counted.report).toEqual(whole.report);
        expect(counted.report.secrets).toEqual({
          scrubbed: 3,
          tooShortToScrub: 3,
          skipped: 1,
          unopened: 1,
        });
        expect(counted.report.workspaces).toEqual({ withSecrets: 1, matched: 1 });
        expect(counted.report.stores?.messages).toEqual({ rows: 3, workspaces: 1 });
        expect(counted.report.stores?.turns).toEqual({ rows: 1, workspaces: 1 });
        expect(counted.report.secretMatches?.map((each) => each.rows)).toEqual([3, 1, 1]);
        expect((yield* textOf(main)).text).toContain(SECRET);

        const written = yield* scrubbedThrough(SCRUB_MODE.WRITE, ONE_ROW_A_CALL);
        expect(written.calls).toBeGreaterThan(2);
        expect(written.report.written).toEqual({
          messages: 2,
          turns: 1,
          conversations: 0,
          agent_approval: 0,
        });
        expect(written.report.changedMeanwhile).toBe(0);
        expect(written.report.unchanged).toBe(1);

        const revisionBefore = yield* journalRevisionOf(mine.conversationId);

        const stale = yield* replaceHeld(
          SCRUBBED_STORE.MESSAGES,
          {
            id: main,
            conversationId: mine.conversationId,
            content: [{ type: "text", text: "old" }],
          },
          [{ type: "text", text: "new" }],
        );

        expect(stale).toBe(false);
        expect(yield* journalRevisionOf(mine.conversationId)).toBe(revisionBefore);

        const after = yield* scrubbedThrough(SCRUB_MODE.DRY_RUN, WHOLE);
        expect(after.report.stores?.messages.rows).toBe(1);
        expect(after.report.stores?.turns.rows).toBe(0);
        expect((yield* textOf(ticked)).text).toContain(DIGITS);

        const scrubbed = yield* textOf(main);
        expect(scrubbed.text).toContain("deploy with [redacted] now");
        expect(scrubbed.revision).not.toBeNull();
        expect((yield* textOf(nested)).text).toContain("then [redacted]");
        expect((yield* textOf(config)).text).toContain(CONFIG);
        expect((yield* textOf(host)).text).toContain(WORDY);
        expect((yield* textOf(elsewhere)).text).toContain(SECRET);

        const [detail] = yield* db
          .select({ failureDetail: turns.failureDetail })
          .from(turns)
          .where(eq(turns.id, turn?.id ?? ""));

        expect(detail?.failureDetail).toBe("exit 1: token [redacted] refused");

        for (const answered of [counted, written, after].flatMap((run) => run.answers)) {
          expect(answered).not.toContain(SECRET);
          expect(answered).not.toContain("CLOUDFLARE_API_TOKEN");
        }
      }),
  );
});
