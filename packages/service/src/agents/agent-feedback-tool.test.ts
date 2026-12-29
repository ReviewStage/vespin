import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { getTestDB, openAccount } from "@repo/database/testing";
import type { UnparsedWireValue } from "@repo/wire";
import { jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { FEEDBACK_UNREPLYABLE_NOTE } from "../accounts/agent-feedback.js";
import { ACTION_RESULT_STATUS } from "../core.js";
import { runSendFeedback } from "./agent-feedback-tool.js";
import { AGENT_CALLER } from "./agent-tools.js";

const FEEDBACK = "The list jumps";
const REPLY_TO = "ada@company.com";

const accountWith = (domain: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const userId = yield* openAccount;
    const email = `${userId}@${domain}`;
    yield* db.update(user).set({ email }).where(eq(user.id, userId));

    return { userId, email };
  });

const sendAs = (userId: string, input: UnparsedWireValue) =>
  Effect.gen(function* () {
    const courier = recordingHttpClient(() => jsonResponse({}));

    const answer = yield* Effect.provide(
      runSendFeedback(
        {
          caller: {
            kind: AGENT_CALLER.MEMBER,
            userId,
            workspaceId: randomUUID(),
            clientId: "client",
          },
        },
        input,
      ),
      courier.layer,
    );

    return { answer, sent: courier.requests.map(({ body }) => JSON.parse(body ?? "")) };
  });

it.layer(getTestDB())("send_feedback", (it) => {
  it.effect("notes an account that cannot receive a reply until a replyTo is given", () =>
    Effect.gen(function* () {
      const hosted = yield* accountWith("mail.com");
      const plain = yield* sendAs(hosted.userId, { feedback: FEEDBACK });
      expect(plain.answer).toEqual({ status: ACTION_RESULT_STATUS.ACCEPTED });
      expect(plain.sent).toEqual([expect.objectContaining({ email: hosted.email })]);
      expect(plain.sent[0]).not.toHaveProperty("replyTo");

      const local = yield* accountWith("vespin.local");
      const unanswerable = yield* sendAs(local.userId, { feedback: FEEDBACK });
      expect(unanswerable.answer).toEqual({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        note: FEEDBACK_UNREPLYABLE_NOTE,
      });

      const given = yield* sendAs(local.userId, { feedback: FEEDBACK, replyTo: ` ${REPLY_TO} ` });
      expect(given.answer).toEqual({ status: ACTION_RESULT_STATUS.ACCEPTED });
      expect(given.sent).toEqual([
        expect.objectContaining({ email: local.email, replyTo: REPLY_TO }),
      ]);
    }),
  );

  it.effect("names and judges the caller's own account, and leaves another's as it was", () =>
    Effect.gen(function* () {
      const other = yield* accountWith("vespin.local");
      const caller = yield* accountWith("mail.com");

      const { answer, sent } = yield* sendAs(caller.userId, {
        feedback: FEEDBACK,
        replyTo: REPLY_TO,
      });

      expect(answer).toEqual({ status: ACTION_RESULT_STATUS.ACCEPTED });
      expect(sent).toEqual([expect.objectContaining({ email: caller.email })]);
      expect(JSON.stringify(sent)).not.toContain(other.userId);

      const db = yield* Database;

      const kept = yield* db
        .select({ email: user.email })
        .from(user)
        .where(eq(user.id, other.userId));

      expect(kept).toEqual([{ email: other.email }]);
    }),
  );

  it.effect("notes an account whose email is too long to send", () =>
    Effect.gen(function* () {
      const { userId } = yield* accountWith(`${"a".repeat(254)}.com`);
      const { answer, sent } = yield* sendAs(userId, { feedback: FEEDBACK });

      expect(answer).toHaveProperty("note", FEEDBACK_UNREPLYABLE_NOTE);
      expect(sent[0]).not.toHaveProperty("email");
    }),
  );

  it.effect("refuses a replyTo that cannot receive mail, and sends nothing", () =>
    Effect.gen(function* () {
      const { userId } = yield* accountWith("vespin.local");

      for (const replyTo of ["", "not an address", "ada@vespin.local"]) {
        const { answer, sent } = yield* sendAs(userId, { feedback: FEEDBACK, replyTo });

        expect(answer, replyTo).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: expect.stringContaining("`replyTo`"),
        });
        expect(sent).toEqual([]);
      }
    }),
  );
});
