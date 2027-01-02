import { randomUUID } from "node:crypto";
import { Duration } from "effect";
import { Redis } from "../core/redis.js";
import { SESSION_CLAIM, sessionClaimKey } from "../models/session-claims.js";

export const holdSessionElsewhere = (sessionId: string) =>
  Redis.use((redis) =>
    redis.use((client) =>
      client.set(sessionClaimKey(sessionId), randomUUID(), {
        px: Duration.toMillis(SESSION_CLAIM.HOLD),
      }),
    ),
  );

export const letSessionClaimLapse = (sessionId: string) =>
  Redis.use((redis) => redis.use((client) => client.pexpireat(sessionClaimKey(sessionId), 1)));

export const sessionClaimHolder = (sessionId: string) =>
  Redis.use((redis) => redis.use((client) => client.get<string>(sessionClaimKey(sessionId))));
