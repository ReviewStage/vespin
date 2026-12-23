import { randomUUID } from "node:crypto";
import { Effect } from "effect";
import {
  type AgentSessions,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
} from "../agents/sessions/agent-sessions.js";
import { bootedAtOnce } from "./native-harness-fake.js";

export function recordingSessions() {
  const sent: { readonly sessionId: string; readonly message: SessionMessage }[] = [];

  const sessions: AgentSessions = {
    boot: bootedAtOnce,
    open: () =>
      Effect.succeed({ outcome: SESSION_SEND_OUTCOME.ACCEPTED, sessionId: `wrun_${randomUUID()}` }),
    send: (sessionId, message) =>
      Effect.sync(() => {
        sent.push({ sessionId, message });

        return {
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId,
          deliveryId: randomUUID(),
        } as const;
      }),
    cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
    reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
  };

  return { sent, sessions, sessionsFor: () => Effect.succeed(sessions) };
}
