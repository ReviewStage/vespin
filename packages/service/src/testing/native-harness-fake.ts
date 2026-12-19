import { randomUUID } from "node:crypto";
import { Effect, Layer, Option } from "effect";
import { NATIVE_SESSION_PREFIX } from "../agents/coder-host/native-runtime.js";
import {
  NativeAgentSessions,
  type NativeAgentSessionsService,
  type NativeSessions,
  RUNNER_ANSWER,
  RUNNER_CHOICE,
  TURN_HANDOVER,
} from "../agents/coder-host/runtime-sessions.js";
import {
  type AgentSessions,
  MACHINE_UP,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionTurn,
} from "../agents/sessions/agent-sessions.js";

export type ScriptedSessions = Omit<AgentSessions, "boot"> &
  Partial<Pick<NativeSessions, "answer" | "boot">>;

const BOOTED = new Set<string>();

export const bootedAtOnce: AgentSessions["boot"] = () =>
  Effect.succeed({
    outcome: SESSION_SEND_OUTCOME.ACCEPTED,
    sessionId: `${NATIVE_SESSION_PREFIX.claude_code}${randomUUID()}`,
    up: Effect.succeed(MACHINE_UP.READY),
  } as const);

export function openedOnBoot<Turn extends SessionTurn>(
  sessions: Omit<AgentSessions<Turn>, "boot">,
): AgentSessions<Turn> {
  const booted = BOOTED;

  return {
    ...sessions,
    boot: () =>
      Effect.sync(() => {
        const sessionId = `${NATIVE_SESSION_PREFIX.claude_code}${randomUUID()}`;
        booted.add(sessionId);

        return {
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId,
          up: Effect.succeed(MACHINE_UP.READY),
        } as const;
      }),
    send: (sessionId, message) =>
      booted.delete(sessionId)
        ? Effect.map(sessions.open(message), (opened) =>
            opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED
              ? { outcome: opened.outcome, sessionId, deliveryId: randomUUID() }
              : opened,
          )
        : sessions.send(sessionId, message),
  };
}

export function harnessFor(account: string): string {
  return `harness for ${account}`;
}

export function scriptedHarness(
  script: (account: string) => ScriptedSessions,
): NativeAgentSessionsService {
  const booted = BOOTED;

  const bootedScript = (account: string): ScriptedSessions => {
    const scripted = script(account);

    if (scripted.boot !== undefined) return scripted;

    return {
      ...scripted,
      boot: () =>
        Effect.sync(() => {
          const sessionId = `${NATIVE_SESSION_PREFIX.claude_code}${randomUUID()}`;
          booted.add(sessionId);

          return {
            outcome: SESSION_SEND_OUTCOME.ACCEPTED,
            sessionId,
            up: Effect.succeed(MACHINE_UP.READY),
          } as const;
        }),
      send: (sessionId, message) =>
        booted.delete(sessionId)
          ? Effect.map(scripted.open(message), (opened) =>
              opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED
                ? { outcome: opened.outcome, sessionId, deliveryId: randomUUID() }
                : opened,
            )
          : scripted.send(sessionId, message),
    };
  };

  return {
    sessions: (_runtime, account) => {
      const scripted = bootedScript(account);

      return Option.some(
        Effect.succeed({
          answer: () => Effect.succeed(RUNNER_ANSWER.NOT_LIVE),
          ...scripted,
          retry: (sessionId, message) => scripted.send(sessionId, message),
          retune: () => Effect.succeed(RUNNER_CHOICE.NOT_LIVE),
          halt: () => Effect.succeed(true),
          deliverTurn: () => Effect.succeed(TURN_HANDOVER.HANDED),
          warm: () => Effect.void,
          boot: scripted.boot ?? bootedAtOnce,
        }),
      );
    },
  };
}

export function scriptedHarnessLayer(
  script: (account: string) => ScriptedSessions,
): Layer.Layer<NativeAgentSessions> {
  return Layer.succeed(NativeAgentSessions, scriptedHarness(script));
}

/** @public */
export interface HeardCall {
  readonly call: "open" | "send";
  readonly account: string;
}

export function recordingHarness() {
  const heard: HeardCall[] = [];

  const layer = scriptedHarnessLayer((account) => ({
    open: () =>
      Effect.sync(() => {
        heard.push({ call: "open", account });

        return {
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId: `${NATIVE_SESSION_PREFIX.claude_code}${randomUUID()}`,
        } as const;
      }),
    send: (sessionId) =>
      Effect.sync(() => {
        heard.push({ call: "send", account });

        return {
          outcome: SESSION_SEND_OUTCOME.ACCEPTED,
          sessionId,
          deliveryId: randomUUID(),
        } as const;
      }),
    cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
    reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
  }));

  return { heard, layer };
}
