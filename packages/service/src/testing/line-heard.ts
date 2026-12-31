import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { messages } from "@repo/database/schemas/storage";
import { MESSAGE_ROLE } from "@repo/wire";
import { and, desc, eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { textOf } from "../agents/coder-host/runner-message.js";
import { envelopedLine } from "../agents/coder-host/turn-event.js";

export const newestLineHeard = (userId: string, agentId: string, words: string) =>
  Effect.gen(function* () {
    const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
    const db = yield* Database;

    const [line] = yield* db
      .select({ clientId: messages.clientId })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, agent.conversationId),
          eq(messages.role, MESSAGE_ROLE.USER),
        ),
      )
      .orderBy(desc(messages.seq))
      .limit(1);

    if (line === undefined) return yield* Effect.die("the agent holds no line");

    const { content } = yield* envelopedLine(
      agent,
      line.clientId,
      [{ type: "text", text: words }],
      undefined,
    );

    return textOf(content);
  });
