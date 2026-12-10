import { Effect, Layer } from "effect";
import {
  type SandboxSession,
  SandboxSessions,
  type SandboxSessionsService,
} from "../vercel-usage/sessions.js";

export interface MemorySandboxSessions {
  readonly layer: Layer.Layer<SandboxSessions>;
  readonly sessions: SandboxSession[];
  readonly service: SandboxSessionsService;
}

export function memorySandboxSessions(): MemorySandboxSessions {
  const sessions: SandboxSession[] = [];

  const named = (name: string) =>
    sessions
      .filter((session) => session.sandboxName === name)
      .toSorted((first, second) => second.createdAt - first.createdAt);

  const service: SandboxSessionsService = {
    sessionsOf: (name) => Effect.sync(() => named(name)),
    endedBeforeDelete: (name) =>
      Effect.sync(() => {
        const gone = named(name);

        for (const session of gone) sessions.splice(sessions.indexOf(session), 1);

        return { sessions: gone.filter((session) => session.ended !== undefined) };
      }),
  };

  return { layer: Layer.succeed(SandboxSessions, service), sessions, service };
}
